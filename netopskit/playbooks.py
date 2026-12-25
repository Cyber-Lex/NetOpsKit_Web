"""Playbooks Ansible : vérification, lancement sur l'inventaire de NetOpsKit et historique"""
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import paramiko
import yaml

from .jobs import Cancelled, hub, jobs
from .remote import resolve_targets
from .store import now, store

FOLDER = Path(__file__).parent / "ansible"
GROUPS = {"Routeur": "routeur", "Switch": "switch", "Switch L3": "switch_l3", "Firewall": "firewall", "Serveur": "serveur", "PC": "pc", "Autre": "autre"}
CISCO = ("Routeur", "Switch", "Switch L3")
MAX_OUTPUT = 2_000_000
KEEP_RUNS = 300
RECAP = re.compile(r"^(\S+)\s+: (ok=\d+ .*)$")
LEVELS = ((re.compile(r"(PLAY|TASK|RUNNING HANDLER)\b.*\[|PLAY RECAP"), "command"), (re.compile(r"ok: \["), "success"), (re.compile(r"changed: \["), "warning"),
          (re.compile(r"(fatal|failed): \[|\[?ERROR"), "error"), (re.compile(r"\[WARNING\]"), "warning"))


class Unsafe(str):
    """Valeur qu'Ansible ne doit pas interpréter : un mot de passe peut contenir « {{ »"""


yaml.SafeDumper.add_representer(Unsafe, lambda dumper, value: dumper.represent_scalar("!unsafe", str(value)))


def models():
    """Modèles fournis : la première ligne de chaque fichier est sa description"""
    result = []
    for path in sorted((FOLDER / "modeles").glob("*.yml")):
        comment, _, content = path.read_text(encoding="utf-8").partition("\n")
        result.append({"name": yaml.safe_load(content)[0]["name"], "description": comment.lstrip("# "), "content": content})
    return result


def build_inventory(targets, folder):
    """Écrit inventory.yml et les clés SSH ; ajoute à chaque cible son nom Ansible (« host »)"""
    groups, names = {group: {"hosts": {}} for group in GROUPS.values()}, set()
    cisco = {}
    for index, target in enumerate(targets):
        name = re.sub(r"[^\w.-]", "-", target["name"])
        if name in names or name in groups or name in ("all", "cisco", "localhost", "ungrouped"):
            name += "_" + target["ip"].replace(":", "-")
        names.add(name)
        target["host"] = name
        values = {"ansible_host": target["ip"], "ansible_port": target["port"], "ansible_user": Unsafe(target["username"])}
        if target["password"]:
            values["ansible_password"] = Unsafe(target["password"])
        if target["key"]:
            key = folder / f"key{index}"
            key.touch(0o600)
            key.write_text(target["key"])
            values["ansible_ssh_private_key_file"] = str(key)
        if target["kind"] in CISCO and target["vendor"].strip().lower() in ("", "cisco"):
            cisco[name] = None
            values.update(ansible_connection="ansible.netcommon.network_cli", ansible_network_os="cisco.ios.ios")
            if target["enable_password"]:
                values.update(ansible_become=True, ansible_become_method="enable", ansible_become_password=Unsafe(target["enable_password"]))
        elif target["enable_password"] or target["password"]:  # Mot de passe de sudo, si le playbook demande « become »
            values["ansible_become_password"] = Unsafe(target["enable_password"] or target["password"])
        groups[GROUPS.get(target["kind"], "autre")]["hosts"][name] = values
    inventory = {"all": {"children": {**groups, "cisco": {"hosts": cisco}}}}
    (folder / "inventory.yml").write_text(yaml.safe_dump(inventory, allow_unicode=True), encoding="utf-8")


known_hosts_lock = threading.Lock()


def learn_host_keys(targets):
    """Retient la clé des équipements jamais vus, comme le terminal, puis donne à Ansible les clés connues"""
    def look(target):
        host = target["ip"] if target["port"] == 22 else f"[{target['ip']}]:{target['port']}"
        if store.row("SELECT host FROM host_keys WHERE host = ?", host):
            return
        try:
            with socket.create_connection((target["ip"], target["port"]), timeout=5) as sock:
                transport = paramiko.Transport(sock)
                try:
                    transport.start_client(timeout=10)
                    key = transport.get_remote_server_key()
                finally:
                    transport.close()
            store.run("INSERT OR IGNORE INTO host_keys VALUES (?, ?)", host, f"{key.get_name()} {key.get_base64()}")
        except (OSError, EOFError, paramiko.SSHException):
            pass  # Ansible dira lui-même que l'équipement est injoignable

    with ThreadPoolExecutor(max_workers=20) as executor:
        list(executor.map(look, targets))
    folder = Path.home() / ".ssh"
    folder.mkdir(mode=0o700, exist_ok=True)
    # Écrit à côté puis renommé : un autre playbook peut être en train de le lire
    with known_hosts_lock:
        with tempfile.NamedTemporaryFile("w", dir=folder, delete=False) as f:
            f.writelines(f"{row['host']} {row['key']}\n" for row in store.rows("SELECT * FROM host_keys"))
        os.replace(f.name, folder / "known_hosts")


def workspace():
    """Dossier temporaire en mémoire, lisible par nous seuls : il contient des mots de passe"""
    return Path(tempfile.mkdtemp(prefix="netopskit-", dir="/dev/shm" if os.path.isdir("/dev/shm") else None))


def command(folder, *options):
    # Environnement réduit : un playbook n'a pas à lire le mot de passe de NetOpsKit
    environment = {name: os.environ[name] for name in ("PATH", "HOME", "TZ") if name in os.environ}
    environment.update(ANSIBLE_CONFIG=str(FOLDER / "ansible.cfg"), LANG="C.UTF-8", PYTHONWARNINGS="ignore", PYTHONUNBUFFERED="1")
    return {"args": ["ansible-playbook", "-i", "inventory.yml", *options, "playbook.yml"], "cwd": folder, "env": environment,
            "stdin": subprocess.DEVNULL, "stdout": subprocess.PIPE, "stderr": subprocess.STDOUT}


def check(content):
    """Vérifie la syntaxe sans contacter d'équipement ; renvoie l'erreur et sa ligne"""
    folder = workspace()
    try:
        build_inventory([], folder)
        (folder / "playbook.yml").write_text(content, encoding="utf-8")
        result = subprocess.run(**command(folder, "--syntax-check"), timeout=60)
        output = result.stdout.decode(errors="replace").replace(f"{folder}/", "")
    except subprocess.TimeoutExpired:
        raise ValueError("la vérification a pris trop de temps") from None
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    line = re.search(r"playbook\.yml:(\d+)", output)
    return {"ok": result.returncode == 0, "message": "" if result.returncode == 0 else output[max(0, output.find("[ERROR]")):].strip(), "line": int(line[1]) if line else None}


class Output:
    """Transmet la sortie d'Ansible au journal, sans les secrets, et en retient le bilan"""
    def __init__(self, job, secrets):
        self.job, self.size, self.recap, self.errors, self.in_recap = job, 0, {}, [], False
        words = sorted({part for secret in secrets for part in (secret, json.dumps(secret)[1:-1]) if len(part) >= 4}, key=len, reverse=True)
        self.secrets = re.compile("|".join(map(re.escape, words))) if words else None
        self.level = "response"

    def feed(self, lines):
        """Regroupe les lignes voisines de même niveau : un message par paquet, pas un par ligne"""
        block, level = [], None
        for line in lines:
            line = re.sub(r" \*{3,}$", "", line.rstrip())
            if self.secrets:
                line = self.secrets.sub("********", line)
            self.level = next((name for pattern, name in LEVELS if pattern.match(line)), "error" if self.level == "error" and line else "response")
            if self.level == "error":
                self.errors.append(line)
                del self.errors[20:]
            self.in_recap = self.in_recap or line.startswith("PLAY RECAP")
            match = RECAP.match(line) if self.in_recap else None
            if match:
                self.recap[match[1]] = {key: int(value) for key, value in re.findall(r"(\w+)=(\d+)", match[2])}
            if block and self.level != level:
                self.log(block, level)
                block = []
            level = self.level
            block.append(line)
        if block:
            self.log(block, level)

    def log(self, block, level):
        text = "\n".join(block)
        if not text.strip() or self.size > MAX_OUTPUT:
            return
        self.size += len(text)
        self.job.log(text, level)
        if self.size > MAX_OUTPUT:
            self.job.log("Sortie trop longue : la suite n'est pas affichée.", "warning")


def execute(job, playbook, targets, simulation, variables):
    """Lance ansible-playbook ; renvoie (compte rendu, bilan par équipement) ou lève l'échec avec son bilan dans job.recap"""
    folder, process = workspace(), None

    def stop(force=signal.SIGTERM):
        if process and process.poll() is None:
            os.killpg(process.pid, force)
            if force == signal.SIGTERM:
                timer = threading.Timer(5, stop, (signal.SIGKILL,))
                timer.daemon = True
                timer.start()

    try:
        build_inventory(targets, folder)
        learn_host_keys(targets)
        (folder / "playbook.yml").write_text(playbook, encoding="utf-8")
        options = ["--check", "--diff"] if simulation else []
        if variables.strip():
            (folder / "variables.yml").write_text(variables, encoding="utf-8")
            options += ["-e", "@variables.yml"]
        output = Output(job, [target[name] for target in targets for name in ("password", "enable_password")])
        job.check()
        process = subprocess.Popen(**command(folder, *options), start_new_session=True)
        job.on_cancel = stop
        if job.cancelled:  # Arrêt demandé juste avant que « stop » soit en place
            stop()
        rest = b""
        while chunk := os.read(process.stdout.fileno(), 65536):
            *lines, rest = (rest + chunk).split(b"\n")
            output.feed([line.decode(errors="replace").replace(f"{folder}/", "") for line in lines])
        output.feed([rest.decode(errors="replace")] if rest else [])
        code = process.wait()
        by_host = {target["host"]: target for target in targets}
        job.recap = [{"host": host, "id": by_host.get(host, {}).get("id"), **counts} for host, counts in output.recap.items()]
        job.check()
        return report(code, job.recap, output.errors)
    finally:
        stop(signal.SIGKILL)
        shutil.rmtree(folder, ignore_errors=True)


def report(code, recap, errors):
    bad = [f"{row['host']} ({'injoignable' if row['unreachable'] else 'échec'})" for row in recap if row["unreachable"] or row["failed"]]
    if bad:
        hint = " La clé SSH d'un équipement a changé : voyez « Oublier la clé SSH » dans l'inventaire." if "has changed" in " ".join(errors).lower() else ""
        raise RuntimeError(f"{len(bad)} équipement(s) sur {len(recap)} en erreur : {', '.join(bad[:10])}{'…' if len(bad) > 10 else '.'}{hint}")
    if code:
        raise RuntimeError(errors[0] if errors else f"ansible-playbook s'est arrêté avec le code {code}")
    if not recap:
        raise RuntimeError("aucun des équipements choisis ne correspond à la ligne « hosts: » du playbook")
    changed = sum(row["changed"] > 0 for row in recap)
    return f"{len(recap)} équipement(s) traité(s), {changed} modifié(s)"


def start(playbook, device_ids, username="", password="", simulation=False, variables=""):
    targets = resolve_targets(device_ids, "", username, password)
    content = store.decrypt(playbook["content"])

    def work(job):
        started, job.recap = time.time(), []
        run_id = store.insert("playbook_runs", playbook_id=playbook["id"], name=playbook["name"], targets=", ".join(target["name"] for target in targets),
                              simulation=int(simulation), status="running", created_at=now())
        store.run("DELETE FROM playbook_runs WHERE id <= ?", run_id - KEEP_RUNS)
        status, message = "error", "Interrompu"
        try:
            message = execute(job, content, targets, simulation, variables)
            message = f"Simulation : {message}" if simulation else message
            status = "success"
            return message
        except Cancelled:
            message = "Annulé"
            raise
        except Exception as e:
            message = str(e)
            raise
        finally:
            store.update("playbook_runs", run_id, status=status, message=message, recap=json.dumps(job.recap),
                         output=store.encrypt(json.dumps(job.lines)), duration=time.time() - started)
            hub.publish("playbooks")
    title = f"{'Simulation de ' if simulation else ''}{playbook['name']} ({len(targets)} équipement{'s' if len(targets) > 1 else ''})"
    return jobs.start("playbook", title, playbook["name"], work)


def close_interrupted():
    """Au démarrage : les exécutions coupées par l'arrêt du serveur ne sont plus en cours"""
    store.run("UPDATE playbook_runs SET status = 'error', message = 'Interrompu par l''arrêt du serveur' WHERE status = 'running'")
