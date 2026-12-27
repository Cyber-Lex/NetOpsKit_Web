"""API de NetOpsKit, terminal et événements en direct"""
import asyncio
import csv
import io
import ipaddress
import json
import os
import shutil
import signal
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import quote, urlsplit

import psutil
from fastapi import Body, FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from paramiko import SSHException
from pydantic import BaseModel, Field, field_validator

from . import configs, maintenance, network, playbooks, remote
from .ios_update import start_update
from .jobs import hub, jobs
from .remote import resolve_targets, sessions
from .store import BACKUPS, SESSION_LIFE, START, SYSLOG_DIR, TFTP_ROOT, now, store
from .syslog import SEVERITIES, SyslogServer
from .tftp import TFTPServer

STATIC = Path(__file__).parent.parent / "static"
COOKIE = "netopskit"
PUBLIC = ("/api/login", "/api/health")
CSP = ("default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; "
       "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")

syslog = SyslogServer(int(os.environ.get("NETOPSKIT_SYSLOG_PORT", 514)))


class TFTPService:
    def __init__(self):
        self.server, self.started, self.logs = None, 0, []
        self.port = int(os.environ.get("NETOPSKIT_TFTP_PORT", 69))

    def log(self, level, message):
        self.logs.append({"time": time.strftime("%H:%M:%S"), "level": level, "text": message})
        del self.logs[:-500]
        hub.publish("tftp")

    def start(self):
        if not self.server:
            server = TFTPServer(TFTP_ROOT, self.log, port=self.port)
            server.start()
            self.server, self.started = server, time.time()
            self.log("success", f"Serveur démarré sur le port {self.port}")

    def stop(self):
        if self.server:
            self.server.stop()
            self.server = None
            self.log("info", "Serveur arrêté")

    def status(self):
        transfers = self.server.get_transfers() if self.server else {}
        return {"running": bool(self.server), "port": self.port, "uptime": time.time() - self.started if self.server else 0,
                "logs": self.logs, "files": self.files(),
                "transfers": [{"client": client, **transfer} for client, transfer in transfers.items()]}

    @staticmethod
    def files():
        return [{"name": str(path.relative_to(TFTP_ROOT)), "size": path.stat().st_size, "modified": int(path.stat().st_mtime)}
                for path in sorted(TFTP_ROOT.rglob("*")) if path.is_file() and path.suffix != ".part"]


tftp = TFTPService()


def start_service(name, service):
    try:
        service.start()
    except OSError as e:
        raise ValueError(f"{name} : le port {service.port} ne peut pas être ouvert ({e.strerror})") from None


@asynccontextmanager
async def lifespan(_):
    hub.loop = asyncio.get_running_loop()
    for folder in (BACKUPS, TFTP_ROOT, SYSLOG_DIR):
        folder.mkdir(parents=True, exist_ok=True)
    for name, service in (("tftp", tftp), ("syslog", syslog)):
        if store.setting(f"{name}_auto", False):
            try:
                start_service(name, service)
            except ValueError as e:
                store.log_operation(name, "démarrage", "error", str(e))
    playbooks.close_interrupted()
    network.supervisor.start()
    maintenance.start_scheduler()
    yield
    tftp.stop()
    syslog.stop()
    for session in sessions.list():
        sessions.close(session["id"])


app = FastAPI(title="NetOpsKit", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


def same_origin(connection):
    """Refuse les requêtes lancées par la page d'un autre site"""
    origin = connection.headers.get("origin")
    return not origin or urlsplit(origin).netloc == connection.headers.get("host")


@app.middleware("http")
async def guard(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/"):
        if request.method != "GET" and not same_origin(request):
            return JSONResponse({"detail": "Origine refusée"}, 403)
        if path not in PUBLIC and not store.valid_session(request.cookies.get(COOKIE)):
            return JSONResponse({"detail": "Connexion requise"}, 401)
    response = await call_next(request)
    response.headers.update({"Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"})
    response.headers["Cache-Control"] = "no-store" if path.startswith("/api/") else "no-cache"
    return response


@app.exception_handler(ValueError)
@app.exception_handler(ConnectionError)
@app.exception_handler(SSHException)
async def refused(_, error):
    return JSONResponse({"detail": str(error)}, 422)


LABELS = {"ip": "adresse IP", "name": "nom", "port": "port", "new": "nouveau mot de passe (10 caractères au moins)", "image": "nom de l'image IOS",
          "tftp_server": "adresse du serveur TFTP", "next_run": "première exécution", "interval": "intervalle", "kind": "type"}


@app.exception_handler(RequestValidationError)
async def invalid(_, error):
    fields = dict.fromkeys(str(item["loc"][-1]) for item in error.errors())
    return JSONResponse({"detail": "Valeur refusée : " + ", ".join(LABELS.get(field, field) for field in fields)}, 422)


def found(row, label="Élément introuvable"):
    if not row:
        raise HTTPException(404, label)
    return row


def download(content, filename):
    return Response(content, media_type="text/plain; charset=utf-8",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"})


# Accès
failures = {}


class Login(BaseModel):
    password: str = Field(max_length=200)


class PasswordChange(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(min_length=10, max_length=200)


def open_session(response):
    response.set_cookie(COOKIE, store.new_session(), max_age=SESSION_LIFE, httponly=True, samesite="strict",
                        secure=True)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/login")
async def login(data: Login, request: Request, response: Response):
    client = request.client.host
    recent = [moment for moment in failures.get(client, []) if time.time() - moment < 300]
    if len(recent) >= 10:
        raise HTTPException(429, "Trop d'essais. Réessayez dans cinq minutes.")
    if not await asyncio.to_thread(store.check_password, data.password):
        failures[client] = recent + [time.time()]
        await asyncio.sleep(1)
        raise HTTPException(401, "Mot de passe incorrect")
    failures.pop(client, None)
    open_session(response)
    return {}


@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE)
    return {}


@app.put("/api/password")
def change_password(data: PasswordChange, response: Response):
    if os.environ.get("NETOPSKIT_PASSWORD"):
        raise ValueError("Le mot de passe est fixé par NETOPSKIT_PASSWORD : changez-le dans le fichier .env")
    if not store.check_password(data.current):
        raise ValueError("Mot de passe actuel incorrect")
    store.set_password(data.new)
    open_session(response)
    return {}


# État général
@app.get("/api/state")
def state():
    """Tout ce qu'il faut pour afficher l'application, au chargement ou après une coupure"""
    return {"devices": list_devices(), "links": store.rows("SELECT * FROM links"), "states": network.supervisor.summary(),
            "jobs": [job.summary() for job in jobs.jobs.values()], "sessions": sessions.list(), "keys": list_keys(),
            "tftp": bool(tftp.server), "syslog": syslog.running}


@app.get("/api/catalogue")
def catalogue():
    return {**configs.catalogue(), "kinds": network.KINDS, "severities": SEVERITIES, "playbook_models": playbooks.models(), "playbook_groups": playbooks.GROUPS}


@app.get("/api/dashboard")
def dashboard():
    devices, states = list_devices(), network.supervisor.summary()
    kinds = {}
    for device in devices:
        kind = kinds.setdefault(device["kind"], {"kind": device["kind"], "total": 0, "online": 0})
        kind["total"] += 1
        kind["online"] += bool(states.get(device["id"], {}).get("online"))
    alerts = [{"level": "error", "title": f"{device['name']} ne répond plus", "detail": device["ip"], "time": states[device["id"]]["since"]}
              for device in devices if states.get(device["id"], {}).get("online") is False]
    # Un échec n'est plus une alerte dès que la même opération a réussi
    alerts += [{"level": "warning", "title": f"{row['kind'].capitalize()} en échec : {row['target']}", "detail": row["detail"], "time": row["created_at"]}
               for row in store.rows("""SELECT * FROM operations WHERE id IN (SELECT MAX(id) FROM operations GROUP BY kind, target)
                   AND status = 'error' AND detail != 'Annulé' AND kind != 'supervision' AND created_at > datetime('now', 'localtime', '-7 days')""")]
    disk, memory = shutil.disk_usage(BACKUPS), psutil.virtual_memory()
    if disk.used / disk.total > 0.9:
        alerts.append({"level": "warning", "title": "Disque presque plein", "detail": f"{disk.free // 2 ** 30} Go libres", "time": now()})
    counts = store.row("""SELECT (SELECT COUNT(*) FROM configurations) AS configurations, (SELECT COUNT(*) FROM backups WHERE error IS NULL) AS backups,
        (SELECT COUNT(*) FROM tasks) AS tasks, (SELECT COUNT(*) FROM tasks WHERE enabled = 1) AS active_tasks""")
    return {"total": len(devices), "online": sum(kind["online"] for kind in kinds.values()), "kinds": list(kinds.values()), **counts,
            "alerts": sorted(alerts, key=lambda alert: alert["time"], reverse=True)[:20],
            "activity": store.rows("SELECT * FROM operations ORDER BY id DESC LIMIT 12"),
            "next_tasks": store.rows("SELECT name, next_run FROM tasks WHERE enabled = 1 ORDER BY next_run LIMIT 5"),
            "system": {"cpu": psutil.cpu_percent(), "memory": memory.percent, "disk": disk.used * 100 / disk.total,
                       "uptime": time.time() - START},
            "tftp": bool(tftp.server), "syslog": syslog.running, "syslog_count": syslog.count}


# Inventaire et carte
class Device(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    ip: str
    kind: Literal[network.KINDS] = "Autre"
    port: int = Field(22, ge=1, le=65535)
    username: str = Field("", max_length=100)
    password: str | None = Field(None, max_length=500)  # None : garder l'actuel
    enable_password: str | None = Field(None, max_length=500)
    key_id: int | None = None
    location: str = Field("", max_length=200)
    vendor: str = Field("", max_length=100)
    model: str = Field("", max_length=100)
    serial: str = Field("", max_length=100)
    mac: str = Field("", max_length=50)
    notes: str = Field("", max_length=2000)

    @field_validator("ip")
    @classmethod
    def valid_ip(cls, value):
        return str(ipaddress.ip_address(value.strip()))


class Position(BaseModel):
    x: float
    y: float


class Link(BaseModel):
    source: int
    target: int


def list_devices():
    rows = store.rows("SELECT * FROM devices ORDER BY name COLLATE NOCASE")
    for row in rows:  # Les secrets ne sortent jamais du serveur
        row["has_password"], row["has_enable"] = bool(row.pop("password")), bool(row.pop("enable_password"))
    return rows


def device_values(data, device_id=0):
    values = data.model_dump()
    for name in ("password", "enable_password"):
        secret = values.pop(name)
        if secret is not None:
            values[name] = store.encrypt(secret)
    other = store.row("SELECT name FROM devices WHERE ip = ? AND id != ?", values["ip"], device_id)
    if other:
        raise ValueError(f"L'adresse {values['ip']} est déjà celle de {other['name']}")
    return values


def inventory_changed():
    network.supervisor.wake.set()
    hub.publish("inventory")


@app.post("/api/devices")
def add_device(data: Device):
    device_id = store.insert("devices", **device_values(data), created_at=now())
    inventory_changed()
    return {"id": device_id}


@app.put("/api/devices/{device_id}")
def edit_device(device_id: int, data: Device):
    found(store.row("SELECT id FROM devices WHERE id = ?", device_id))
    store.update("devices", device_id, **device_values(data, device_id))
    inventory_changed()
    return {}


@app.delete("/api/devices/{device_id}")
def remove_device(device_id: int):
    store.run("DELETE FROM devices WHERE id = ?", device_id)
    inventory_changed()
    return {}


@app.put("/api/devices/{device_id}/position")
def move_device(device_id: int, data: Position):
    store.update("devices", device_id, x=data.x, y=data.y)
    return {}


@app.delete("/api/devices/{device_id}/host-key")
def forget_key(device_id: int):
    remote.forget_host_key(found(store.row("SELECT ip FROM devices WHERE id = ?", device_id))["ip"])
    return {}


@app.get("/api/devices/{device_id}/history")
def device_history(device_id: int):
    return network.supervisor.history(device_id)


@app.post("/api/devices/check")
def check_devices():
    network.supervisor.wake.set()
    return {}


@app.post("/api/links")
def add_link(data: Link):
    network.add_link(data.source, data.target)
    hub.publish("inventory")
    return {}


@app.delete("/api/links/{link_id}")
def remove_link(link_id: int):
    store.run("DELETE FROM links WHERE id = ?", link_id)
    hub.publish("inventory")
    return {}


async def read_body(request, limit):
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise ValueError("Fichier trop volumineux")
    return body


@app.post("/api/import-map")
async def import_map(request: Request):
    added = await asyncio.to_thread(network.import_netmap, await read_body(request, 5_000_000))
    hub.publish("inventory")
    return {"added": added}


class Scan(BaseModel):
    network: str = Field(max_length=50)


@app.post("/api/scan")
def scan(data: Scan):
    return {"job": network.start_scan(data.network).id}


# Opérations suivies
@app.get("/api/jobs/{job_id}")
def job_detail(job_id: int):
    job = found(jobs.jobs.get(job_id), "Ce journal n'est plus disponible")
    return {**job.summary(), "lines": list(job.lines)}


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: int):
    found(jobs.jobs.get(job_id)).cancel()
    return {}


# Clés SSH
class Key(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    content: str = Field(max_length=20000)


def list_keys():
    return store.rows("SELECT id, name, created_at FROM ssh_keys ORDER BY name")


@app.post("/api/keys")
def add_key(data: Key):
    content = data.content.strip() + "\n"
    remote.load_key(content)
    if store.row("SELECT id FROM ssh_keys WHERE name = ?", data.name):
        raise ValueError("Une clé porte déjà ce nom")
    store.insert("ssh_keys", name=data.name, content=store.encrypt(content), created_at=now())
    hub.publish("inventory")
    return {}


@app.delete("/api/keys/{key_id}")
def remove_key(key_id: int):
    store.run("DELETE FROM ssh_keys WHERE id = ?", key_id)
    hub.publish("inventory")
    return {}


# Sessions et injection
class Address(BaseModel):
    """Équipement de l'inventaire, ou adresse et identifiants saisis"""
    device_id: int | None = None
    ip: str = Field("", max_length=100)
    port: int = Field(22, ge=1, le=65535)
    username: str = Field("", max_length=100)
    password: str = Field("", max_length=500)
    enable_password: str = Field("", max_length=500)

    def target(self):
        if self.device_id is None and "," in self.ip:
            raise ValueError("Une seule adresse est attendue")
        target = resolve_targets([self.device_id] if self.device_id else [], "" if self.device_id else self.ip, self.username, self.password)[0]
        if not self.device_id:
            target["port"] = self.port
        if self.enable_password:
            target["enable_password"] = self.enable_password
        return target


class SerialPort(BaseModel):
    port: str
    baudrate: int = Field(9600, ge=300, le=921600)


class Injection(BaseModel):
    session: str
    config: str = Field(max_length=2_000_000)


console_count = iter(range(1, 10 ** 9))


@app.post("/api/sessions/ssh")
def open_ssh(data: Address):
    target = data.target()
    return sessions.open("ssh", f"{target['name']} ({target['ip']})" if target["name"] != target["ip"] else target["ip"],
                         remote.SSHLink(target), target).summary()


@app.get("/api/serial-ports")
def serial_ports():
    return remote.server_ports()


@app.post("/api/sessions/serial")
def open_serial(data: SerialPort):
    try:
        return sessions.open("console", f"{data.port} (serveur)", remote.SerialLink(data.port, data.baudrate)).summary()
    except OSError as e:
        raise ValueError(f"Port série inaccessible : {e}") from None


@app.post("/api/sessions/browser")
def open_browser():
    return sessions.open("console", f"Console {next(console_count)} (ce poste)", remote.BrowserLink()).summary()


@app.delete("/api/sessions/{session_id}")
def close_session(session_id: str):
    sessions.close(session_id)
    return {}


@app.post("/api/inject")
def start_injection(data: Injection):
    session = sessions.get(data.session)
    return {"job": remote.inject(data.config, target=session.target, session=session).id}


class ConsoleCommands(BaseModel):
    session: str
    values: dict[str, Any]


@app.post("/api/stormshield/execute")
def execute_stormshield(data: ConsoleCommands):
    session = sessions.get(data.session)
    if session.kind != "console":
        raise ValueError("Choisissez une session console")
    commands = configs.generate("Stormshield", data.values).splitlines()

    def work(job):
        for index, command in enumerate(commands, 1):
            job.check()
            job.log("CONFIG PASSWD=********" if command.startswith("CONFIG PASSWD=") else command, "command")
            session.link.write((command + "\r\n").encode())
            time.sleep(1)
            answer = remote.read_tap(session).strip()
            if answer:
                job.log(answer.replace(data.values["password"], "********"), "response")
            job.progress(index * 100 / len(commands))
        return "Commandes envoyées au firewall. Vérifiez ses réponses dans le journal."
    return {"job": jobs.start("stormshield", f"Configuration sur {session.label}", session.label, remote.with_console(session, work)).id}


# Configurations
class Generation(BaseModel):
    tool: Literal["Base", "Switch", "CME", "Stormshield"]
    values: dict[str, Any]


class Configuration(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    tool: str = Field(max_length=50)
    content: str = Field(min_length=1, max_length=2_000_000)


@app.post("/api/generate")
def generate(data: Generation):
    return {"content": configs.generate(data.tool, data.values)}


@app.get("/api/configurations")
def list_configurations():
    return store.rows("SELECT id, name, tool, size, created_at FROM configurations ORDER BY id DESC")


@app.post("/api/configurations")
def save_configuration(data: Configuration):
    # Chiffrée : elle contient des mots de passe en clair
    return {"id": store.insert("configurations", name=data.name, tool=data.tool, content=store.encrypt(data.content),
                               size=len(data.content.encode()), created_at=now())}


@app.get("/api/configurations/{config_id}")
def read_configuration(config_id: int):
    row = found(store.row("SELECT * FROM configurations WHERE id = ?", config_id))
    return {"name": row["name"], "content": store.decrypt(row["content"])}


@app.delete("/api/configurations/{config_id}")
def remove_configuration(config_id: int):
    store.run("DELETE FROM configurations WHERE id = ?", config_id)
    return {}


# Maintenance
class Targets(BaseModel):
    device_ids: list[int] = []
    ips: str = Field("", max_length=5000)
    username: str = Field("", max_length=100)
    password: str = Field("", max_length=500)

    def resolve(self):
        return resolve_targets(self.device_ids, self.ips, self.username, self.password)


class ResetRequest(Targets):
    kind: Literal["Routeur", "Switch", "Stormshield"]
    confirm: Literal[True]


class BackupRequest(Targets):
    folder: str = Field("", max_length=200)


class Task(Targets):
    name: str = Field(min_length=1, max_length=100)
    folder: str = Field("", max_length=200)
    frequency: Literal[tuple(maintenance.FREQUENCIES)]
    interval: int = Field(1, ge=1, le=1000)
    enabled: bool = True
    next_run: datetime
    keep_password: bool = False


@app.post("/api/reset")
def reset(data: ResetRequest):
    return maintenance.start_many(data.resolve(), lambda target: maintenance.start_reset(target, data.kind))


@app.post("/api/backup")
def backup(data: BackupRequest):
    maintenance.backup_folder(data.folder)
    return maintenance.start_many(data.resolve(), lambda target: maintenance.start_backup(target, data.folder))


@app.get("/api/tasks")
def list_tasks():
    tasks = store.rows("SELECT * FROM tasks ORDER BY name COLLATE NOCASE")
    for task in tasks:
        targets = maintenance.task_targets(task)
        task["targets"] = {**targets, "password": "", "has_password": bool(targets["password"])}
    return tasks


def task_values(data, current=None):
    maintenance.backup_folder(data.folder)
    targets = {name: getattr(data, name) for name in ("device_ids", "ips", "username", "password")}
    if data.keep_password and current:
        targets["password"] = maintenance.task_targets(current)["password"]
    resolve_targets(**targets)  # Refuser tout de suite une tâche qui échouerait à chaque fois
    return {"name": data.name, "targets": store.encrypt(json.dumps(targets)), "folder": data.folder, "frequency": data.frequency,
            "interval": data.interval, "enabled": int(data.enabled), "next_run": data.next_run.strftime(maintenance.DATE_FORMAT)}


def one_task(task_id):
    return found(store.row("SELECT * FROM tasks WHERE id = ?", task_id))


@app.post("/api/tasks")
def add_task(data: Task):
    return {"id": store.insert("tasks", **task_values(data))}


@app.put("/api/tasks/{task_id}")
def edit_task(task_id: int, data: Task):
    store.update("tasks", task_id, **task_values(data, one_task(task_id)))
    return {}


@app.post("/api/tasks/{task_id}/toggle")
def toggle_task(task_id: int):
    store.update("tasks", task_id, enabled=1 - one_task(task_id)["enabled"])
    return {}


@app.post("/api/tasks/{task_id}/run")
def run_task(task_id: int):
    task = one_task(task_id)
    return maintenance.run_task(task, maintenance.task_targets(task))


@app.delete("/api/tasks/{task_id}")
def remove_task(task_id: int):
    store.run("DELETE FROM tasks WHERE id = ?", task_id)
    return {}


class Update(Address):
    image: str = Field("", max_length=200, pattern=r"^[\w./-]*$")
    tftp_server: str = Field("", max_length=50, pattern=r"^[\w.:-]*$")


@app.post("/api/ios-update")
def ios_update(data: Update):
    if data.image and not data.tftp_server:
        raise ValueError("Indiquez l'adresse du serveur TFTP")
    return {"job": start_update(data.target(), data.image, data.tftp_server).id}


# Playbooks Ansible
class PlaybookText(BaseModel):
    content: str = Field(min_length=1, max_length=500_000)


class Playbook(PlaybookText):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field("", max_length=300)


class PlaybookRun(BaseModel):
    device_ids: list[int] = Field(min_length=1)
    username: str = Field("", max_length=100)
    password: str = Field("", max_length=500)
    simulation: bool = False
    variables: str = Field("", max_length=50_000)


def playbook_values(data, playbook_id=0):
    if store.row("SELECT id FROM playbooks WHERE name = ? AND id != ?", data.name, playbook_id):
        raise ValueError("Un playbook porte déjà ce nom")
    # Chiffré : un playbook peut contenir des mots de passe
    return {"name": data.name, "description": data.description, "content": store.encrypt(data.content), "updated_at": now()}


def one_playbook(playbook_id):
    return found(store.row("SELECT * FROM playbooks WHERE id = ?", playbook_id), "Ce playbook n'existe plus")


@app.get("/api/playbooks")
def list_playbooks():
    return store.rows("""SELECT p.id, p.name, p.description, p.updated_at, r.status, r.created_at AS last_run FROM playbooks p
        LEFT JOIN playbook_runs r ON r.id = (SELECT MAX(id) FROM playbook_runs WHERE playbook_id = p.id) ORDER BY p.name COLLATE NOCASE""")


@app.post("/api/playbooks")
def add_playbook(data: Playbook):
    playbook_id = store.insert("playbooks", **playbook_values(data))
    hub.publish("playbooks")
    return {"id": playbook_id}


@app.post("/api/playbooks/check")
def check_playbook(data: PlaybookText):
    return playbooks.check(data.content)


@app.get("/api/playbooks/{playbook_id}")
def read_playbook(playbook_id: int):
    row = one_playbook(playbook_id)
    return {**row, "content": store.decrypt(row["content"])}


@app.put("/api/playbooks/{playbook_id}")
def edit_playbook(playbook_id: int, data: Playbook):
    one_playbook(playbook_id)
    store.update("playbooks", playbook_id, **playbook_values(data, playbook_id))
    hub.publish("playbooks")
    return {}


@app.delete("/api/playbooks/{playbook_id}")
def remove_playbook(playbook_id: int):
    store.run("DELETE FROM playbooks WHERE id = ?", playbook_id)
    hub.publish("playbooks")
    return {}


@app.post("/api/playbooks/{playbook_id}/run")
def run_playbook(playbook_id: int, data: PlaybookRun):
    return {"job": playbooks.start(one_playbook(playbook_id), **data.model_dump()).id}


@app.get("/api/playbook-runs")
def list_playbook_runs():
    return store.rows("SELECT id, playbook_id, name, targets, simulation, status, message, duration, created_at FROM playbook_runs ORDER BY id DESC")


@app.get("/api/playbook-runs/{run_id}")
def read_playbook_run(run_id: int):
    row = found(store.row("SELECT * FROM playbook_runs WHERE id = ?", run_id))
    return {**row, "recap": json.loads(row["recap"]), "lines": json.loads(store.decrypt(row.pop("output")) or "[]")}


@app.delete("/api/playbook-runs/{run_id}")
def remove_playbook_run(run_id: int):
    store.run("DELETE FROM playbook_runs WHERE id = ? AND status != 'running'", run_id)
    hub.publish("playbooks")
    return {}


# Déploiement Windows : le serveur range des documents, il n'en lit ni n'en exécute le contenu
class WindowsItem(BaseModel):
    kind: Literal["config", "script", "pack", "model"]
    name: str = Field(min_length=1, max_length=100)
    description: str = Field("", max_length=500)
    tags: str = Field("", max_length=200)
    content: dict


def windows_values(data):
    content = json.dumps(data.content, ensure_ascii=False)
    if len(content) > 2_000_000:
        raise ValueError("Cet élément dépasse 2 Mo")
    # Chiffré : un script personnalisé peut contenir un secret
    return {**data.model_dump(exclude={"content"}), "content": store.encrypt(content), "updated_at": now()}


def one_windows_item(item_id):
    return found(store.row("SELECT * FROM windows_items WHERE id = ?", item_id), "Cet élément n'existe plus")


@app.get("/api/windows")
def list_windows():
    return {"items": store.rows("SELECT id, kind, name, description, tags, updated_at FROM windows_items ORDER BY updated_at DESC, id DESC"),
            "favourites": store.setting("windows_favourites", [])}


@app.post("/api/windows")
def add_windows_item(data: WindowsItem):
    item_id = store.insert("windows_items", **windows_values(data))
    hub.publish("windows")
    return {"id": item_id}


@app.put("/api/windows/favourites")
def set_windows_favourites(data: list[Annotated[str, Field(max_length=200)]] = Body(max_length=2000)):
    store.set_setting("windows_favourites", list(dict.fromkeys(data)))
    hub.publish("windows")
    return {}


@app.get("/api/windows/{item_id}")
def read_windows_item(item_id: int):
    row = one_windows_item(item_id)
    return {**row, "content": json.loads(store.decrypt(row["content"]))}


@app.put("/api/windows/{item_id}")
def edit_windows_item(item_id: int, data: WindowsItem):
    one_windows_item(item_id)
    store.update("windows_items", item_id, **windows_values(data))
    hub.publish("windows")
    return {}


@app.delete("/api/windows/{item_id}")
def remove_windows_item(item_id: int):
    store.run("DELETE FROM windows_items WHERE id = ?", item_id)
    hub.publish("windows")
    return {}


# Historique
@app.get("/api/backups")
def list_backups():
    rows = store.rows("SELECT * FROM backups ORDER BY id DESC LIMIT 1000")
    for row in rows:
        path = row.pop("path")
        row["file"] = str(Path(path).relative_to(BACKUPS)) if path and Path(path).is_relative_to(BACKUPS) else path
    return rows


@app.get("/api/backups/{backup_id}")
def read_backup(backup_id: int):
    row = found(store.row("SELECT * FROM backups WHERE id = ?", backup_id))
    if not row["path"] or not Path(row["path"]).is_file():
        raise HTTPException(404, "Le fichier de cette sauvegarde n'existe plus")
    return {"name": Path(row["path"]).name, "content": Path(row["path"]).read_text(encoding="utf-8")}


@app.delete("/api/backups/{backup_id}")
def remove_backup(backup_id: int):
    row = found(store.row("SELECT * FROM backups WHERE id = ?", backup_id))
    if row["path"]:
        Path(row["path"]).unlink(missing_ok=True)
    store.run("DELETE FROM backups WHERE id = ?", backup_id)
    return {}


@app.get("/api/operations")
def list_operations():
    return store.rows("SELECT * FROM operations ORDER BY id DESC LIMIT 500")


# TFTP
def tftp_path(name):
    path = (TFTP_ROOT / name).resolve()
    if not path.is_relative_to(TFTP_ROOT.resolve()) or path == TFTP_ROOT.resolve():
        raise ValueError("Nom de fichier refusé")
    return path


@app.get("/api/tftp")
def tftp_status():
    return {**tftp.status(), "auto": store.setting("tftp_auto", False)}


@app.put("/api/tftp/files/{name:path}")
async def upload_file(name: str, request: Request):
    path = tftp_path(name)
    if path.exists():
        raise ValueError(f"{name} existe déjà : supprimez-le d'abord")
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".part")
    try:
        with open(partial, "wb") as f:  # Par morceaux : une image IOS peut dépasser le gigaoctet
            async for chunk in request.stream():
                await asyncio.to_thread(f.write, chunk)
        partial.rename(path)
    finally:
        partial.unlink(missing_ok=True)
    hub.publish("tftp")
    return {}


@app.get("/api/tftp/files/{name:path}")
def download_file(name: str):
    path = tftp_path(name)
    if not path.is_file():
        raise HTTPException(404, "Fichier introuvable")
    return FileResponse(path, filename=path.name)


@app.delete("/api/tftp/files/{name:path}")
def remove_file(name: str):
    tftp_path(name).unlink(missing_ok=True)
    hub.publish("tftp")
    return {}


@app.post("/api/tftp/{action}")
def control_tftp(action: Literal["start", "stop"]):
    start_service("TFTP", tftp) if action == "start" else tftp.stop()
    hub.publish("services", tftp=bool(tftp.server), syslog=syslog.running)
    return {}


# Syslog
@app.get("/api/syslog")
def syslog_status():
    return {**syslog.status(), "auto": store.setting("syslog_auto", False)}


@app.get("/api/syslog/messages")
def syslog_messages():
    return list(syslog.messages)


@app.delete("/api/syslog/messages")
def clear_messages():
    syslog.messages.clear()
    return {}


@app.delete("/api/syslog/stats")
def clear_stats():
    syslog.reset_stats()
    return {}


@app.get("/api/syslog/export")
def export_messages(host: str = "", severity: int = 7, text: str = "", form: Literal["csv", "txt"] = "csv"):
    rows = [(date, source, facility, SEVERITIES[level], message) for _, date, source, facility, level, message in list(syslog.messages)
            if (not host or source == host) and level <= severity and text.lower() in message.lower()]
    header = ("Date", "Source", "Facility", "Severity", "Message")
    if form == "txt":
        return download("\n".join("\t".join(row) for row in (header, *rows)), "syslog.txt")
    output = io.StringIO()
    # Une cellule commençant par « = » serait exécutée par un tableur
    csv.writer(output, quoting=csv.QUOTE_ALL).writerows([[f"'{cell}" if cell[:1] in "=+-@" and cell else cell for cell in row] for row in (header, *rows)])
    return download("\ufeff" + output.getvalue(), "syslog.csv")


@app.get("/api/syslog/files")
def syslog_files():
    return [{"name": path.name, "size": path.stat().st_size} for path in sorted(SYSLOG_DIR.glob("*.log"), key=lambda p: (p.stem[-10:], p.name), reverse=True)]


@app.get("/api/syslog/files/{name}")
def syslog_file(name: str):
    path = SYSLOG_DIR / name
    if path.parent != SYSLOG_DIR or not path.is_file():
        raise HTTPException(404, "Fichier introuvable")
    return FileResponse(path, filename=name)


@app.post("/api/syslog/{action}")
def control_syslog(action: Literal["start", "stop"]):
    start_service("Syslog", syslog) if action == "start" else syslog.stop()
    hub.publish("services", tftp=bool(tftp.server), syslog=syslog.running)
    return {}


# Réglages
class Settings(BaseModel):
    ping_interval: int = Field(30, ge=5, le=3600)
    tftp_auto: bool = False
    syslog_auto: bool = False
    syslog_save: bool = True
    syslog_keep_days: int = Field(90, ge=0, le=3650)


@app.get("/api/settings")
def read_settings():
    return {name: store.setting(name, field.default) for name, field in Settings.model_fields.items()} | {
        "password_fixed": bool(os.environ.get("NETOPSKIT_PASSWORD")), "backups": str(BACKUPS)}


@app.put("/api/settings")
def save_settings(data: Settings):
    for name in data.model_fields_set:
        store.set_setting(name, getattr(data, name))
    syslog.save, syslog.keep_days = store.setting("syslog_save", True), store.setting("syslog_keep_days", 90)
    network.supervisor.wake.set()
    return {}


@app.post("/api/restart")
def restart():
    """Arrête le serveur : Docker relance aussitôt le conteneur"""
    threading.Timer(0.5, os.kill, (os.getpid(), signal.SIGTERM)).start()
    return {}


# Temps réel
async def accept(websocket):
    if not same_origin(websocket) or not store.valid_session(websocket.cookies.get(COOKIE)):
        await websocket.close(4401)
        return False
    await websocket.accept()
    return True


async def forward(websocket, queue):
    """Envoie la file au navigateur jusqu'à None"""
    while (message := await queue.get()) is not None:
        await websocket.send_text(message)
    await websocket.close()


@app.websocket("/ws/events")
async def events(websocket: WebSocket):
    if not await accept(websocket):
        return
    queue = asyncio.Queue(5000)
    hub.clients.add(queue)
    sender = asyncio.create_task(forward(websocket, queue))
    try:
        while True:
            await websocket.receive_text()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.clients.discard(queue)
        sender.cancel()


def watch_session(session, queue):
    """Met dans la file l'écran actuel puis tout ce qui s'affiche ; None à la fin de la session"""
    loop = asyncio.get_running_loop()

    def listener(text):
        loop.call_soon_threadsafe(queue.put_nowait, json.dumps({"out": text}) if text is not None else None)
    queue.put_nowait(json.dumps({"out": session.attach(listener)}))
    return listener


def control_session(session, message):
    if "in" in message:
        session.type(message["in"])
    elif "size" in message and hasattr(session.link, "resize"):
        session.link.resize(*(min(500, max(2, int(value))) for value in message["size"]))


# Secours en HTTPS ordinaire : Safari refuse les websockets d'un serveur au certificat auto-signé
def stream(queue, close):
    async def lines():
        try:
            yield ": ouvert\n\n"
            while True:
                try:
                    message = await asyncio.wait_for(queue.get(), 15)
                except TimeoutError:
                    yield ": présent\n\n"  # Révèle un navigateur parti sans prévenir
                    continue
                if message is None:
                    return
                yield f"data: {message}\n\n"
        finally:
            close()
    return StreamingResponse(lines(), media_type="text/event-stream")


@app.get("/api/stream/events")
async def stream_events():
    queue = asyncio.Queue(5000)
    hub.clients.add(queue)
    return stream(queue, lambda: hub.clients.discard(queue))


@app.get("/api/stream/sessions/{session_id}")
async def stream_session(session_id: str):
    session, queue = found(sessions.items.get(session_id)), asyncio.Queue()
    listener = watch_session(session, queue)

    def close():
        session.listeners.discard(listener)
        session.used = time.time()
    return stream(queue, close)


@app.post("/api/stream/sessions/{session_id}")
def write_session(session_id: str, message: dict[str, Any]):
    control_session(sessions.get(session_id), message)
    return {}


@app.websocket("/ws/sessions/{session_id}")
async def terminal(websocket: WebSocket, session_id: str):
    """Messages JSON : in (clavier), out (écran), rx et tx (octets du port série relayés par le navigateur), size"""
    if not await accept(websocket):
        return
    session = sessions.items.get(session_id)
    if not session:
        await websocket.close(4404)
        return
    loop, queue = asyncio.get_running_loop(), asyncio.Queue()
    link, relay = session.link, False

    def send(kind, data):
        loop.call_soon_threadsafe(queue.put_nowait, json.dumps({kind: data}))

    listener = watch_session(session, queue)
    sender = asyncio.create_task(forward(websocket, queue))
    try:
        while True:
            message = await websocket.receive_json()
            if "rx" in message and relay:
                link.received.put(message["rx"].encode("latin-1"))
            elif "relay" in message and isinstance(link, remote.BrowserLink) and not link.send:
                relay = True
                link.send = lambda data: send("tx", data.decode("latin-1"))
            else:
                await asyncio.to_thread(control_session, session, message)
    except (WebSocketDisconnect, RuntimeError, ConnectionError, OSError, ValueError, KeyError):
        pass
    finally:
        session.listeners.discard(listener)
        session.used = time.time()
        if relay:
            link.close()
        sender.cancel()


app.mount("/", StaticFiles(directory=STATIC, html=True))
