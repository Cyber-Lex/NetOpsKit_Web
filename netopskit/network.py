"""Ping, scan réseau, surveillance des équipements et import des cartes du logiciel de bureau"""
import io
import ipaddress
import pickle
import re
import socket
import subprocess
import threading
from collections import deque
from concurrent.futures import ThreadPoolExecutor, as_completed

from .jobs import hub, jobs
from .store import now, store

KINDS = ("PC", "Routeur", "Switch", "Switch L3", "Firewall", "Serveur", "Autre")
MAX_ADDRESSES = 1024


def ping(ip, timeout=1.0):
    """Un ping ; renvoie la latence en ms, ou None sans réponse"""
    try:
        result = subprocess.run(["ping", "-n", "-c", "1", "-W", str(timeout), ip], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                timeout=timeout + 2)
    except (OSError, subprocess.SubprocessError):
        return None
    match = re.search(rb"time=([\d.]+)", result.stdout)
    return float(match[1]) if result.returncode == 0 and match else None


def parse_network(text):
    text = text.strip()
    if "/" not in text and text.rstrip(".").count(".") == 2:  # « 192.168.1 » équivaut à 192.168.1.0/24
        text = text.rstrip(".") + ".0/24"
    try:
        network = ipaddress.IPv4Network(text, strict=False)
    except ValueError:
        raise ValueError(f"Réseau invalide : {text}. Exemples : 192.168.1.0/24 ou 192.168.1") from None
    if network.num_addresses > MAX_ADDRESSES:
        raise ValueError(f"Réseau trop grand : {MAX_ADDRESSES} adresses au plus (/22)")
    return network


def start_scan(text):
    network = parse_network(text)
    addresses = [str(ip) for ip in network.hosts()]

    def look(job, ip):
        if job.cancelled or ping(ip, 0.5) is None:
            return None
        try:
            return socket.gethostbyaddr(ip)[0]
        except (OSError, UnicodeError):
            return ""

    def work(job):
        found = []
        with ThreadPoolExecutor(max_workers=100) as executor:
            futures = {executor.submit(look, job, ip): ip for ip in addresses}
            for done, future in enumerate(as_completed(futures), 1):
                if future.result() is not None:
                    found.append({"ip": futures[future], "name": future.result()})
                    found.sort(key=lambda host: ipaddress.ip_address(host["ip"]))
                    job.progress(done * 100 / len(addresses), list(found))
                job.progress(done * 100 / len(addresses))
        job.check()
        return f"{len(found)} appareil(s) trouvé(s) sur {network}"
    return jobs.start("scan", f"Scan de {network}", str(network), work, exclusive=False)


class Supervisor:
    """Interroge régulièrement chaque équipement de l'inventaire"""
    def __init__(self):
        self.states = {}  # id -> {"online", "latency", "since", "history"}
        self.wake = threading.Event()

    def start(self):
        threading.Thread(target=self._loop, daemon=True).start()

    def _loop(self):
        with ThreadPoolExecutor(max_workers=50) as executor:
            while True:
                self.wake.clear()
                try:
                    devices = store.rows("SELECT id, name, ip FROM devices")
                    for device, latency in zip(devices, executor.map(lambda device: ping(device["ip"]), devices)):
                        self.record(device, latency)
                    for gone in set(self.states) - {device["id"] for device in devices}:
                        self.states.pop(gone, None)
                    hub.publish("states", states=self.summary(), checked=now())
                except Exception as e:
                    store.log_operation("supervision", "surveillance", "error", str(e))
                self.wake.wait(store.setting("ping_interval", 30))

    def record(self, device, latency):
        online = latency is not None
        state = self.states.get(device["id"])
        if not state or state["online"] != online:
            if state or not online:
                store.log_operation("supervision", f"{device['name']} ({device['ip']})", "success" if online else "error",
                                    "De nouveau en ligne" if online else "Ne répond plus")
            history = state["history"] if state else deque(maxlen=1000)
            state = self.states[device["id"]] = {"online": online, "since": now(), "history": history}
        state["latency"] = latency
        state["history"].append((now(), latency))

    def summary(self):
        return {device_id: {key: state[key] for key in ("online", "latency", "since")} for device_id, state in list(self.states.items())}

    def history(self, device_id):
        return list(self.states.get(device_id, {}).get("history", ()))


supervisor = Supervisor()


class MapUnpickler(pickle.Unpickler):
    """Carte = données simples : refuser tout objet, un .netmap piégé exécuterait du code"""
    def find_class(self, module, name):
        if name == "_unpickle_enum":  # line_style des anciennes cartes, inutilisé
            return lambda *_: None
        raise pickle.UnpicklingError(f"objet interdit dans une carte : {module}.{name}")


def import_netmap(data):
    """Ajoute à l'inventaire les équipements d'une carte .netmap ; les adresses déjà connues sont conservées"""
    kinds = {"pc_icon.png": "PC", "routeur.png": "Routeur", "switch.png": "Switch", "SW3.png": "Switch L3", "firewall.png": "Firewall"}
    try:
        content = MapUnpickler(io.BytesIO(data)).load()
        equipment = [(old_id, str(saved["name"]), str(ipaddress.ip_address(saved["ip"])),
                      kinds.get(re.split(r"[\\/]", saved["icon_path"])[-1], "Autre"), float(saved["pos_x"]), float(saved["pos_y"]),
                      str(saved.get("notes") or "")) for old_id, saved in content["equipment"].items()]
        links = [(link["start_item_id"], link["end_item_id"]) for link in content.get("connections", {}).values()]
    except Exception as e:  # Un fichier abîmé peut lever n'importe quoi
        raise ValueError(f"Carte illisible : {e}") from None
    added, ids = 0, {}
    for old_id, name, ip, kind, x, y, notes in equipment:
        known = store.row("SELECT id FROM devices WHERE ip = ?", ip)
        ids[old_id] = known["id"] if known else store.insert("devices", name=name, ip=ip, kind=kind, x=x, y=y, notes=notes, created_at=now())
        added += not known
    for source, target in links:
        if source in ids and target in ids and ids[source] != ids[target]:
            add_link(ids[source], ids[target])
    supervisor.wake.set()
    return added


def add_link(source, target):
    if source == target:
        raise ValueError("un équipement ne peut pas être relié à lui-même")
    source, target = sorted((source, target))
    store.run("INSERT OR IGNORE INTO links (source, target) VALUES (?, ?)", source, target)
