"""Serveur Syslog : réception, statistiques, un fichier par équipement et par jour"""
import itertools
import re
import socket
import threading
import time
from collections import Counter, deque
from datetime import datetime, timedelta

from .jobs import hub
from .store import SYSLOG_DIR, store

FACILITIES = ("kern", "user", "mail", "daemon", "auth", "syslog", "lpr", "news", "uucp", "cron", "authpriv", "ftp", "ntp",
              "security", "console", "solaris-cron", "local0", "local1", "local2", "local3", "local4", "local5", "local6", "local7")
SEVERITIES = ("Emergency", "Alert", "Critical", "Error", "Warning", "Notice", "Informational", "Debug")
MAX_MESSAGES = 10000


def facility_name(number):
    return FACILITIES[number] if number < len(FACILITIES) else f"unknown({number})"


def parse_syslog_message(message):
    """« <PRI>texte » -> (facility, sévérité, texte) ; local7/info sans priorité"""
    match = re.match(r"<(\d+)>(.*)", message, re.DOTALL)
    return (*divmod(int(match[1]), 8), match[2]) if match else (23, 6, message)


class SyslogServer:
    def __init__(self, port=514, folder=SYSLOG_DIR):
        self.port, self.folder = port, folder
        self.running = False
        self.sock = None
        self.messages = deque(maxlen=MAX_MESSAGES)
        self.numbers = itertools.count(1)
        self.pending = []  # Messages pas encore envoyés aux navigateurs
        self.error = ""
        self.save, self.keep_days = store.setting("syslog_save", True), store.setting("syslog_keep_days", 90)
        self.reset_stats()

    def reset_stats(self):
        self.started, self.count = time.time(), 0
        self.hosts, self.facilities, self.severities = Counter(), Counter(), Counter()

    def start(self):
        if self.running:
            return
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 * 1024 * 1024)  # Absorbe les rafales
            sock.bind(("0.0.0.0", self.port))
        except OSError:
            sock.close()
            raise
        sock.settimeout(0.5)
        self.sock, self.running, self.error = sock, True, ""
        self.reset_stats()
        self.threads = [threading.Thread(target=target, daemon=True) for target in (self._receive, self._broadcast)]
        for thread in self.threads:
            thread.start()

    def stop(self):
        if self.running:
            self.running = False
            self.sock.close()
            for thread in self.threads:
                thread.join(timeout=1)  # Sinon un redémarrage rapide laisserait deux lecteurs

    def _receive(self):
        files = {}  # hôte -> (date, fichier ouvert)
        while self.running:
            try:
                data, (host, _) = self.sock.recvfrom(8192)
                now = datetime.now()
                facility, severity, text = parse_syslog_message(data.decode("utf-8", errors="replace").strip("\r\n\0 "))
                message = [next(self.numbers), f"{now:%Y-%m-%d %H:%M:%S}", host, facility_name(facility), severity, text]
                self.count += 1
                self.hosts[host] += 1
                self.facilities[message[3]] += 1
                self.severities[SEVERITIES[severity]] += 1
                self.messages.append(message)
                self.pending.append(message)
                if self.save:
                    self._write(files, host, now, f"<{message[3]}.{severity}> {text}")
            except TimeoutError:
                continue
            except Exception as e:
                if self.running:  # Sinon le socket vient d'être fermé par stop()
                    self.error = str(e)
                    time.sleep(0.1)
        for _, log_file in files.values():
            log_file.close()

    def _write(self, files, host, now, line):
        day = f"{now:%Y-%m-%d}"
        if files.get(host, ("",))[0] != day:
            if host in files:
                files.pop(host)[1].close()
            self.folder.mkdir(parents=True, exist_ok=True)
            self.purge()
            files[host] = day, open(self.folder / f"{host}_{day}.log", "a", encoding="utf-8")
        files[host][1].write(f"[{now:%Y-%m-%d %H:%M:%S}] {line}\n")
        files[host][1].flush()

    def purge(self):
        """Supprime les fichiers plus vieux que la durée de conservation (0 : tout garder)"""
        if self.keep_days:
            oldest = f"{datetime.now() - timedelta(days=self.keep_days):%Y-%m-%d}"
            for path in self.folder.glob("*_????-??-??.log"):
                if path.stem[-10:] < oldest:
                    path.unlink()

    def _broadcast(self):
        """Regroupe les messages : un envoi par quart de seconde suffit à l'œil"""
        while self.running:
            time.sleep(0.25)
            batch, self.pending = self.pending, []
            if batch:
                hub.publish("syslog", messages=batch[-500:], count=self.count)

    def status(self):
        uptime = time.time() - self.started if self.running else 0
        return {"running": self.running, "port": self.port, "error": self.error, "count": self.count, "uptime": uptime,
                "rate": self.count / max(1, uptime) if self.running else 0, "save": self.save, "keep_days": self.keep_days,
                "hosts": self.hosts.most_common(500), "facilities": self.facilities.most_common(),
                "severities": [[name, self.severities[name]] for name in SEVERITIES]}
