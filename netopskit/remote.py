"""Connexions SSH et sessions interactives (SSH, port série du serveur, port série du navigateur)"""
import codecs
import io
import queue
import socket
import threading
import time
import uuid

import paramiko
import serial
from serial.tools import list_ports

from .injection import ConfigInjector
from .jobs import hub, jobs
from .store import store

KEY_CLASSES = (paramiko.Ed25519Key, paramiko.ECDSAKey, paramiko.RSAKey)


def load_key(content):
    for key_class in KEY_CLASSES:
        try:
            return key_class.from_private_key(io.StringIO(content))
        except paramiko.PasswordRequiredException:
            raise ValueError("clé protégée par une phrase secrète : fournissez une clé sans phrase") from None
        except (paramiko.SSHException, ValueError, IndexError):
            continue
    raise ValueError("clé privée illisible (formats acceptés : RSA, ECDSA, Ed25519)")


class RememberHostKey(paramiko.MissingHostKeyPolicy):
    """Mémorise la clé au premier contact, puis refuse une clé différente"""
    def missing_host_key(self, client, hostname, key):
        seen = f"{key.get_name()} {key.get_base64()}"
        known = store.row("SELECT key FROM host_keys WHERE host = ?", hostname)
        if not known:
            store.run("INSERT OR REPLACE INTO host_keys VALUES (?, ?)", hostname, seen)
        elif known["key"] != seen:
            raise paramiko.SSHException(
                "la clé SSH de cet équipement a changé. Si c'est normal (réinitialisation, clé régénérée), "
                "utilisez « Oublier la clé SSH » dans l'inventaire")


def forget_host_key(ip):
    store.run("DELETE FROM host_keys WHERE host = ? OR host LIKE ?", ip, f"[{ip}]:%")


def resolve_targets(device_ids=(), ips="", username="", password=""):
    """Équipements de l'inventaire et adresses saisies ; un identifiant saisi remplace celui de l'inventaire"""
    targets = {}
    for device_id in device_ids:
        device = store.row("SELECT * FROM devices WHERE id = ?", device_id)
        if not device:
            raise ValueError("équipement absent de l'inventaire")
        targets[device["ip"]] = device
    for ip in filter(None, (part.strip() for part in ips.split(","))):
        targets.setdefault(ip, store.row("SELECT * FROM devices WHERE ip = ?", ip) or {"ip": ip, "name": ip, "port": 22})
    if not targets:
        raise ValueError("choisissez au moins un équipement")
    result = []
    for device in targets.values():
        key = None if username or not device.get("key_id") else store.row("SELECT content FROM ssh_keys WHERE id = ?", device["key_id"])
        target = {"id": device.get("id"), "vendor": device.get("vendor", ""), "ip": device["ip"], "name": device["name"], "port": device["port"], "kind": device.get("kind", ""),
                  "username": username or device.get("username", ""),
                  "password": password if username else store.decrypt(device.get("password")),
                  "enable_password": store.decrypt(device.get("enable_password")),
                  "key": store.decrypt(key["content"]) if key else None}
        if not target["username"]:
            raise ValueError(f"aucun identifiant pour {device['ip']} : complétez l'inventaire ou saisissez-le")
        result.append(target)
    return result


def connect(target, timeout=10):
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(RememberHostKey())
    try:
        client.connect(target["ip"], port=target["port"], username=target["username"], password=target["password"] or None,
                       pkey=load_key(target["key"]) if target["key"] else None, timeout=timeout, banner_timeout=timeout,
                       auth_timeout=timeout, look_for_keys=False, allow_agent=False)
    except Exception as e:
        client.close()
        if isinstance(e, paramiko.AuthenticationException):
            raise ConnectionError("identifiant ou mot de passe refusé") from None
        if isinstance(e, (TimeoutError, OSError)):
            raise ConnectionError(f"{target['ip']} ne répond pas sur le port {target['port']} ({e})") from None
        raise
    client.get_transport().set_keepalive(30)
    client.get_transport().sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)  # Sinon 40 ms perdues par ligne
    return client


# Liaisons : read() attend au plus une demi-seconde et lève ConnectionError quand la liaison est coupée
class SSHLink:
    def __init__(self, target):
        self.client = connect(target)
        self.channel = self.client.invoke_shell(term="xterm", width=120, height=40)
        self.channel.settimeout(0.5)

    def read(self):
        try:
            data = self.channel.recv(65535)
        except TimeoutError:
            return b""
        if not data:
            raise ConnectionError("connexion fermée par l'équipement")
        return data

    def write(self, data):
        self.channel.sendall(data)

    def resize(self, columns, rows):
        self.channel.resize_pty(columns, rows)

    def close(self):
        self.client.close()


class SerialLink:
    """Port série branché sur la machine qui héberge le conteneur"""
    def __init__(self, port, baudrate):
        if port not in {info.device for info in list_ports.comports()}:
            raise ValueError("port série inconnu du serveur")
        self.port = serial.Serial(port, baudrate, timeout=0.5)

    def read(self):
        try:
            return self.port.read(self.port.in_waiting or 1)
        except (serial.SerialException, OSError, TypeError) as e:
            raise ConnectionError(f"port série perdu ({e})") from None

    def write(self, data):
        self.port.write(data)

    def close(self):
        self.port.close()


class BrowserLink:
    """Port série branché sur le poste de l'utilisateur : le navigateur relaie les octets"""
    def __init__(self):
        self.received = queue.Queue()
        self.send = None  # Fourni par la websocket du navigateur
        self.closed = False

    def read(self):
        try:
            return self.received.get(timeout=0.5)
        except queue.Empty:
            if self.closed:
                raise ConnectionError("le navigateur a fermé le port série") from None
            return b""

    def write(self, data):
        if self.closed or not self.send:
            raise ConnectionError("le navigateur a fermé le port série")
        self.send(data)

    def close(self):
        self.closed = True


class Session:
    SCROLLBACK = 200_000
    IDLE = 30 * 60

    def __init__(self, kind, label, link, target=None):
        self.id = uuid.uuid4().hex
        self.kind, self.label, self.link, self.target = kind, label, link, target
        self.created = self.used = time.time()
        self.screen = ""
        self.listeners = set()
        self.tap = None  # File lue par une opération qui a pris la main sur la console
        self.closed = False
        self.lock = threading.Lock()

    def summary(self):
        return {"id": self.id, "kind": self.kind, "label": self.label, "created": self.created, "busy": bool(self.tap)}

    def start(self):
        threading.Thread(target=self._pump, daemon=True).start()

    def _pump(self):
        decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
        try:
            while not self.closed:
                text = decoder.decode(self.link.read())
                if text:
                    self.show(text)
                    if self.tap:
                        self.tap.put(text)
                elif not self.listeners and not self.tap and time.time() - self.used > self.IDLE:
                    break
        except Exception as e:
            self.show(f"\r\n\x1b[33m{e}\x1b[0m\r\n")
        sessions.close(self.id)

    def show(self, text):
        with self.lock:
            self.used = time.time()
            self.screen = (self.screen + text)[-self.SCROLLBACK:]
            for listener in list(self.listeners):
                listener(text)

    def attach(self, listener):
        with self.lock:
            self.listeners.add(listener)
            return self.screen

    def type(self, text):
        """Frappe au clavier, ignorée pendant une opération qui utilise la même liaison"""
        if not self.tap and not self.closed:
            self.used = time.time()
            self.link.write(text.encode())


class Sessions:
    def __init__(self):
        self.items = {}

    def open(self, kind, label, link, target=None):
        session = Session(kind, label, link, target)
        self.items[session.id] = session
        session.start()
        self.publish()
        return session

    def get(self, session_id):
        if session_id not in self.items:
            raise ValueError("cette session est terminée, reconnectez-vous")
        return self.items[session_id]

    def close(self, session_id):
        session = self.items.pop(session_id, None)
        if session:
            session.closed = True
            session.link.close()
            for listener in list(session.listeners):
                listener(None)
            self.publish()

    def list(self):
        return [session.summary() for session in list(self.items.values())]

    def publish(self):
        hub.publish("sessions", sessions=self.list())


sessions = Sessions()


class SSHInjector(ConfigInjector):
    """Ouvre sa propre connexion : le terminal reste utilisable, et beaucoup d'équipements n'acceptent qu'un canal"""
    def __init__(self, target, *args):
        super().__init__(*args)
        self.target, self.client, self.shell = target, None, None

    def open(self):
        self.client = connect(self.target)
        self.shell = self.client.invoke_shell(width=511)  # Une ligne plus large que l'écran reviendrait coupée
        self.shell.settimeout(30)

    def read(self):
        if self.shell.recv_ready():
            return self.shell.recv(65535).decode(errors="ignore")
        if self.shell.closed or self.shell.eof_received:
            raise ConnectionError("connexion SSH coupée par l'équipement")
        return ""

    def write(self, text):
        self.shell.sendall(text.encode())

    def close(self):
        if self.client:
            self.client.close()


class ConsoleInjector(ConfigInjector):
    EOL = "\r"  # « \r\n » compterait pour deux validations et ferait revenir deux prompts

    def __init__(self, session, *args):
        super().__init__(*args)
        self.session = session

    def read(self):
        return read_tap(self.session)

    def write(self, text):
        self.session.link.write(text.encode())


def read_tap(session):
    text = ""
    while not session.tap.empty():
        text += session.tap.get_nowait()
    if not text and session.closed:
        raise ConnectionError("liaison console coupée")
    return text


def with_console(session, work):
    """Réserve la console à une opération le temps de work(job)"""
    if session.tap:
        raise ValueError("cette console est déjà utilisée par une opération")

    def reserved(job):
        session.tap = queue.Queue()
        sessions.publish()
        try:
            return work(job)
        finally:
            session.tap = None
            sessions.publish()
    return reserved


def inject(config, target=None, session=None):
    """Injecte une configuration par SSH (target) ou sur une console ouverte (session)"""
    def work(job):
        callbacks = (config, lambda level, message: job.log(message, level), lambda sent, total: job.progress(sent * 100 / total))
        injector = SSHInjector(target, *callbacks) if target else ConsoleInjector(session, *callbacks)
        job.on_cancel = injector.stop
        success, message = injector.run()
        if not success:
            raise RuntimeError(message)
        return message

    name = target["ip"] if target else session.label
    return jobs.start("injection", f"Injection sur {name}", name, work if target else with_console(session, work))


def server_ports():
    return [{"device": info.device, "label": info.description} for info in list_ports.comports()]
