"""Détection de la version IOS et mise à jour par TFTP"""
import re
import time

from .jobs import jobs
from .remote import connect

FLASH_LOCATIONS = ("flash:", "bootflash:", "disk0:", "usb0:", "slot0:")
USUAL_IMAGE_SIZE = 50  # Mo
VERSION_PATTERNS = (
    r"Version\s+(\S+),",  # « Version 15.2(4)M3, »
    r"Version\s+(\S+)\s+\[",  # « Version 16.6.1 [ »
    r"IOS.*Version\s+(\S+)",  # IOS XE
)


class IOSUpdate:
    """Sans nom d'image, se contente de détecter la version"""
    def __init__(self, target, job, ios_filename="", tftp_server_ip=""):
        self.target, self.job = target, job
        self.ios_filename, self.tftp_server_ip = ios_filename, tftp_server_ip
        self.ssh = self.shell = None
        job.on_cancel = self.stop

    def log(self, message):
        self.job.log(message)

    def stop(self):
        self.log("Arrêt demandé par l'utilisateur")
        if self.ssh:
            self.ssh.close()

    def run(self):
        try:
            return self.update()
        finally:
            if self.ssh:
                self.ssh.close()

    def update(self):
        self.connect_ssh()
        self.job.progress(10)
        version = self.detect_ios_version()
        self.job.progress(15, {"version": version})
        flash = self.detect_flash_location()
        if not self.ios_filename:
            return f"Version IOS détectée : {version}"
        self.job.progress(20)
        self.check_available_space(flash)
        self.job.progress(30)
        for command in ("configure terminal", "ip tftp blocksize 8192", "exit"):
            self.send(command)
        # Sans image complète, changer le boot puis redémarrer rendrait l'équipement inutilisable
        self.copy_image(flash)
        self.job.progress(85)
        try:
            self.boot_new_image(flash)
        except Exception as e:
            raise RuntimeError(f"Mise à jour non terminée : {e}. Vérifiez « boot system » sur l'équipement avant de le redémarrer.") from e
        return f"Mise à jour de {version} vers {self.ios_filename} terminée. L'équipement redémarre."

    def connect_ssh(self):
        self.log("Connexion SSH...")
        self.ssh = connect(self.target)
        self.shell = self.ssh.invoke_shell()
        self.shell.settimeout(30)
        time.sleep(2)
        if ">" in self.read_output():
            self.log("Passage en mode privilégié...")
            self.shell.send("enable\n")
            time.sleep(1)
            if "Password" in self.read_output():
                self.shell.send(f"{self.target['enable_password']}\n")
                time.sleep(2)
                self.read_output()
        self.log("Connecté avec succès")

    def detect_ios_version(self):
        self.send("terminal length 0")  # Désactiver la pagination
        output = self.send("show version | include Version")
        for pattern in VERSION_PATTERNS:
            match = re.search(pattern, output, re.IGNORECASE)
            if match:
                self.log(f"Version IOS détectée: {match[1]}")
                return match[1]
        raise RuntimeError("Impossible de détecter la version IOS")

    def detect_flash_location(self):
        for location in FLASH_LOCATIONS:
            output = self.send(f"dir {location}", 2)
            if "No such device" not in output and "Error" not in output:
                self.log(f"Emplacement flash détecté: {location}")
                return location
        self.log("Aucun emplacement flash détecté automatiquement. Utilisation de: flash:")
        return "flash:"

    def check_available_space(self, flash):
        match = re.search(r"(\d+) bytes free", self.send(f"dir {flash}", 2))
        if not match:
            self.log("Impossible de déterminer l'espace disponible, poursuite de l'opération...")
            return
        free = int(match[1]) / 1024 / 1024
        # Simple estimation : l'image peut être plus petite, et une copie incomplète arrête tout sans risque
        warning = "" if free >= USUAL_IMAGE_SIZE else f"ATTENTION, moins que les {USUAL_IMAGE_SIZE} Mo d'une image courante : "
        self.log(f"{warning}{free:.1f} Mo disponibles sur {flash}")

    def copy_image(self, flash):
        """Copie l'image par TFTP ; lève une exception si la copie n'est pas complète"""
        self.job.progress(40)
        command = f"copy tftp://{self.tftp_server_ip}/{self.ios_filename} {flash}"
        output = self.send(command)
        for question, answer in (("Address or name of remote host", self.tftp_server_ip),
                                 ("Source filename", self.ios_filename),
                                 ("Destination filename", self.ios_filename)):
            if question in output:
                output = self.send(answer)
        if "already existing" in output.lower() and "confirm" in output.lower():
            self.log("Fichier existant détecté. Confirmation d'écrasement...")
            output = self.send("")
        self.log("Téléchargement en cours. Ce processus peut prendre plusieurs minutes...")
        self.job.progress(45)

        start = reported = time.time()
        tail = ""  # Un message peut être coupé entre deux lectures : on cherche dans la fin du flux
        while not self.job.cancelled:
            output = output or self.read_output()
            tail = (tail + output)[-2000:]
            if "bytes copied" in tail:
                self.log("Transfert TFTP terminé avec succès")
                break
            if "Error" in tail or "failed" in tail.lower() or "timed out" in tail.lower():
                raise RuntimeError(f"Erreur durant le transfert TFTP: {tail.strip()}")
            match = re.search(r"(\d+)/(\d+) bytes", output)
            if match:
                self.job.progress(min(80, 45 + int(match[1]) * 35 // int(match[2])))
            output = ""
            time.sleep(0.5)
            if time.time() - reported > 60:
                reported = time.time()
                self.log(f"Transfert en cours depuis {int((reported - start) / 60)} minutes...")
            if time.time() - start > 1800:
                raise RuntimeError("Le transfert TFTP a pris trop de temps (30 minutes)")
        if self.job.cancelled:
            raise RuntimeError("Mise à jour interrompue. La configuration de démarrage n'a pas été modifiée.")

    def boot_new_image(self, flash):
        for command in ("configure terminal", "no boot system", f"boot system {flash}/{self.ios_filename}", "exit"):
            self.send(command)
        self.send("write memory", 3)
        self.job.progress(95)
        output = self.send("reload", 2).lower()
        if "save" in output and "system configuration has been modified" in output:
            output = self.send("n", 3).lower()
        if "proceed with reload" in output or "[confirm]" in output:
            self.log("Confirmation du redémarrage...")
            output = self.send("").lower()
            if "[confirm]" in output or "y/n" in output:
                self.send("")

    def send(self, command, delay=1):
        """Envoie une commande et renvoie la réponse ; lève une exception si la connexion est perdue"""
        if self.job.cancelled:
            raise ConnectionError("arrêt demandé")
        try:
            self.shell.send(command + "\n")
            time.sleep(delay)
            output = self.read_output()
        except Exception as e:
            raise ConnectionError(f"commande « {command} » non envoyée : {e}") from e
        self.job.log(output.strip() or command, "response")
        return output

    def read_output(self):
        output = ""
        while self.shell.recv_ready():
            output += self.shell.recv(4096).decode("utf-8", errors="ignore")
            time.sleep(0.1)
        return output


def start_update(target, ios_filename="", tftp_server_ip=""):
    title = f"Mise à jour de {target['name']}" if ios_filename else f"Version IOS de {target['name']}"
    return jobs.start("mise à jour" if ios_filename else "détection IOS", title, target["ip"],
                      lambda job: IOSUpdate(target, job, ios_filename, tftp_server_ip).run())
