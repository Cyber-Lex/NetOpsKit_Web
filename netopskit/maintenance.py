"""Réinitialisation, sauvegarde et planification"""
import json
import os
import re
import threading
import time
from datetime import datetime, timedelta

from .jobs import Cancelled, hub, jobs
from .remote import connect, forget_host_key, resolve_targets
from .store import BACKUPS, now, store

DATE_FORMAT = "%Y-%m-%d %H:%M:%S"
FREQUENCIES = {"minutes": timedelta(minutes=1), "hourly": timedelta(hours=1), "daily": timedelta(days=1),
               "weekly": timedelta(weeks=1), "monthly": timedelta(days=30)}


class SSHWork:
    """Ouvre une session SSH et y exécute work(), qui renvoie le compte rendu"""
    def __init__(self, target, job):
        self.target, self.job = target, job

    def log(self, message):
        self.job.log(message)

    def step(self, message, percent):
        self.job.log(message)
        self.job.progress(percent)

    def pause(self, seconds):
        """Attente que l'utilisateur peut interrompre"""
        deadline = time.time() + seconds
        while time.time() < deadline:
            self.job.check()
            time.sleep(min(0.2, max(0, deadline - time.time())))

    def receive(self, channel, label="Réponse reçue"):
        if not channel.recv_ready():
            return ""
        output = channel.recv(65535).decode("utf-8", errors="ignore")
        self.job.log(f"{label} :\n{output.strip()}", "response")
        return output

    def send(self, channel, command, delay):
        self.job.log(command.strip() or "Entrée", "command")
        channel.send(command)
        self.pause(delay)
        return self.receive(channel)

    def run(self):
        self.log(f"Connexion à {self.target['ip']}…")
        client = connect(self.target)
        try:
            channel = client.invoke_shell()
            self.pause(1)
            self.receive(channel, "État initial")
            return self.work(channel)
        finally:
            client.close()


class Reset(SSHWork):
    def __init__(self, target, job, kind):
        super().__init__(target, job)
        self.kind = kind  # « Routeur », « Switch » ou « Stormshield »

    def work(self, channel):
        if self.kind == "Stormshield":
            self.reset_stormshield(channel)
        else:
            self.reset_cisco(channel)
        return f"Réinitialisation réussie pour {self.target['ip']}"

    def confirm_reload(self, channel, output):
        if "proceed with reload" not in output.lower() and "[confirm]" not in output:
            return False
        self.log("Confirmation du redémarrage...")
        channel.send("\n")
        self.pause(1)
        return True

    def reset_cisco(self, channel):
        router = self.kind == "Routeur"
        if not router:
            output = self.send(channel, "delete vlan.dat\n", 2)
            if "delete filename" in output.lower() or "[vlan.dat]?" in output:
                output = self.send(channel, "\n", 3)
            if "delete flash:" in output.lower() or "[confirm]" in output:
                self.send(channel, "\n", 5)
        self.log("Suppression de la configuration de démarrage...")
        output = self.send(channel, "erase startup-config\n", 2)
        if "confirm" in output.lower():
            self.send(channel, "y\n" if router and "[confirm]" not in output else "\n", 5)
        self.log("Lancement du redémarrage...")
        output = self.send(channel, "reload\n", 2)
        if "save" in output.lower() or "system configuration has been modified" in output.lower():
            output = self.send(channel, "n\n", 3)
        confirmed = self.confirm_reload(channel, output)
        if router:  # La demande de confirmation peut arriver en retard
            self.pause(2)
            confirmed = self.confirm_reload(channel, self.receive(channel)) or confirmed
        if not confirmed:
            raise RuntimeError("l'équipement n'a pas demandé la confirmation du redémarrage, vérifiez son état")
        self.log("Redémarrage en cours...")

    def reset_stormshield(self, channel):
        for command, timeout, task in (("cleanfw -c -s -l\n", 180, "Nettoyage du firewall"),
                                       ("defaultconfig -L -r -f -p -c\n", 300, "Restauration de la configuration")):
            self.step(task, 0)
            output = self.send_and_wait(channel, command, timeout, task).lower()
            if "confirm" in output or "[y/n]" in output:
                self.send_and_wait(channel, "y\n", timeout, f"Confirmation : {task.lower()}")
        self.step("Finalisation de la restauration", 95)
        self.pause(12)
        self.log("Restauration terminée avec succès !")
        self.step("Restauration terminée", 100)

    def send_and_wait(self, channel, command, timeout, task):
        """Envoie une commande longue et attend un prompt, une question ou un mot de fin"""
        self.log(f"Envoi de la commande: {command.strip()}")
        channel.send(command)
        output = ""
        start = reported = time.time()
        while time.time() - start < timeout:
            self.pause(0.5)
            output += self.receive(channel)
            if any(word in output.lower() for word in ("#", ">", "confirm", "[y/n]", "done", "completed", "finished")):
                self.step(f"{task} terminé", 100)
                return output
            if time.time() - reported >= 2:
                reported = time.time()
                self.step(f"{task} en cours...", min(int((reported - start) / timeout * 100), 99))
        self.log(f"Délai d'attente dépassé pour la commande: {command.strip()}")
        return output


def clean_config(output):
    """Retire l'écho de la commande et le prompt final : le fichier peut être relu ou réinjecté tel quel"""
    lines = output.replace("\r", "").split("\n")
    if "show running-config" in lines[0]:
        lines = lines[1:]
    if lines and re.fullmatch(r"\S+[>#]\s*", lines[-1]):
        lines = lines[:-1]
    return "\n".join(lines).strip("\n") + "\n"


def backup_folder(folder):
    """Dossier demandé, toujours à l'intérieur du dossier des sauvegardes"""
    path = (BACKUPS / folder.strip().lstrip("/")).resolve()
    if not path.is_relative_to(BACKUPS.resolve()):
        raise ValueError("le sous-dossier doit rester dans le dossier des sauvegardes")
    return path


class Backup(SSHWork):
    def __init__(self, target, job, folder):
        super().__init__(target, job)
        self.folder = folder

    def read_running_config(self, channel, timeout=30):
        """Lit « show running-config » jusqu'au prompt : une lecture unique tronque les grosses configs"""
        channel.send("show running-config\n")
        output = ""
        deadline = time.time() + timeout
        while time.time() < deadline:
            if channel.recv_ready():
                output += channel.recv(65535).decode("utf-8", errors="ignore")
                deadline = time.time() + timeout  # Tant que des données arrivent, on continue
            # « end » (« : end » sur ASA) puis le prompt terminent une running-config
            elif re.search(r"^(?:: )?end\s+\S+[>#]\s*$", output, re.MULTILINE):
                return output
            # NX-OS n'écrit pas « end » : prompt revenu, puis plus rien pendant 5 s
            elif time.time() > deadline - timeout + 5 and re.search(r"\n\S+[>#]\s*$", output):
                if re.search(r"show running-config\s+%", output):
                    raise RuntimeError("commande refusée par l'équipement, sauvegarde annulée")
                return output
            else:
                self.pause(0.1)
        raise RuntimeError("configuration reçue incomplète, sauvegarde annulée")

    def work(self, channel):
        output = self.send(channel, "show running-config | include hostname\n", 2)
        match = re.search(r"^\s*hostname[ \t]+(\S+)", output, re.IGNORECASE | re.MULTILINE)
        self.hostname = match[1] if match else self.target["name"]
        self.job.progress(30)
        moment = datetime.now()
        # Le nom vient de l'équipement, il ne doit pas former un chemin
        filename = re.sub(r"[^\w.-]", "-", f"{self.hostname}_{self.target['ip']}_{moment:%Y-%m-%d_%H%M%S}") + ".txt"
        path = self.folder / f"{moment:%Y-%m-%d}" / filename
        path.parent.mkdir(parents=True, exist_ok=True)
        self.send(channel, "terminal length 0\n", 1)
        self.log("Lecture de la configuration…")
        config = clean_config(self.read_running_config(channel))
        partial = path.with_suffix(".part")
        partial.write_text(config, encoding="utf-8")
        os.replace(partial, path)
        store.insert("backups", ip=self.target["ip"], name=self.hostname, path=str(path), size=path.stat().st_size,
                     origin=self.job.kind, created_at=now())
        return f"Configuration de {self.hostname} sauvegardée ({len(config.splitlines())} lignes)"


def start_backup(target, folder="", kind="sauvegarde"):
    path = backup_folder(folder)

    def work(job):
        try:
            return Backup(target, job, path).run()
        except Exception as e:
            if not isinstance(e, Cancelled):
                store.insert("backups", ip=target["ip"], name=target["name"], error=str(e), origin=kind, created_at=now())
            raise
    return jobs.start(kind, f"Sauvegarde de {target['name']}", target["ip"], work)


def start_reset(target, kind):
    def work(job):
        message = Reset(target, job, kind).run()
        forget_host_key(target["ip"])  # L'équipement aura une nouvelle clé SSH
        return message
    return jobs.start("réinitialisation", f"Réinitialisation de {target['name']}", target["ip"], work)


def start_many(targets, start):
    """Lance une opération par équipement ; un équipement occupé n'empêche pas les autres"""
    started, errors = [], []
    for target in targets:
        try:
            started.append(start(target).id)
        except ValueError as e:
            errors.append(str(e))
    if not started:
        raise ValueError("; ".join(errors))
    return {"jobs": started, "errors": errors}


# Planification
def next_run(task, after):
    return (after + task["interval"] * FREQUENCIES[task["frequency"]]).strftime(DATE_FORMAT)


def run_task(task, targets):
    store.update("tasks", task["id"], last_run=now(), next_run=next_run(task, datetime.now()))
    hub.publish("tasks")
    try:
        return start_many(resolve_targets(targets["device_ids"], targets["ips"], targets["username"], targets["password"]),
                          lambda target: start_backup(target, task["folder"], "planifiée"))
    except ValueError as e:
        store.log_operation("planifiée", task["name"], "error", str(e))
        hub.publish("operation")
        raise


def run_due_tasks():
    for task in store.rows("SELECT * FROM tasks WHERE enabled = 1 AND next_run <= ?", now()):
        try:
            run_task(task, task_targets(task))
        except ValueError:
            pass  # Déjà noté dans l'historique


def task_targets(task):
    return json.loads(store.decrypt(task["targets"]))


def start_scheduler():
    def loop():
        while True:
            try:
                run_due_tasks()
            except Exception as e:
                store.log_operation("planifiée", "planificateur", "error", str(e))
            time.sleep(1)
    threading.Thread(target=loop, daemon=True).start()
