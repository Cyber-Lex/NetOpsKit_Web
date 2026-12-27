"""Données conservées dans le volume : base SQLite, secrets chiffrés, réglages"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from datetime import datetime
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

DATA = Path(os.environ.get("NETOPSKIT_DATA", "/data"))
BACKUPS = Path(os.environ.get("NETOPSKIT_BACKUPS") or DATA / "backups")
TFTP_ROOT = DATA / "tftp"
SYSLOG_DIR = DATA / "syslog"
SESSION_LIFE = 12 * 3600

SCHEMA = """
CREATE TABLE IF NOT EXISTS devices (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, ip TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, port INTEGER NOT NULL DEFAULT 22,
    username TEXT NOT NULL DEFAULT '', password TEXT NOT NULL DEFAULT '', enable_password TEXT NOT NULL DEFAULT '',
    key_id INTEGER REFERENCES ssh_keys(id) ON DELETE SET NULL,
    location TEXT NOT NULL DEFAULT '', vendor TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
    serial TEXT NOT NULL DEFAULT '', mac TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', x REAL, y REAL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY, source INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    target INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE, UNIQUE (source, target));
CREATE TABLE IF NOT EXISTS ssh_keys (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, content TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS configurations (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, tool TEXT NOT NULL, content TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS backups (
    id INTEGER PRIMARY KEY, ip TEXT NOT NULL, name TEXT NOT NULL, path TEXT, size INTEGER NOT NULL DEFAULT 0,
    error TEXT, origin TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, targets TEXT NOT NULL, folder TEXT NOT NULL DEFAULT '', frequency TEXT NOT NULL,
    interval INTEGER NOT NULL, enabled INTEGER NOT NULL, last_run TEXT, next_run TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS operations (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS playbooks (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL, content TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS playbook_runs (
    id INTEGER PRIMARY KEY, playbook_id INTEGER REFERENCES playbooks(id) ON DELETE SET NULL, name TEXT NOT NULL, targets TEXT NOT NULL,
    simulation INTEGER NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', recap TEXT NOT NULL DEFAULT '[]',
    output TEXT NOT NULL DEFAULT '', duration REAL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS windows_items (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, tags TEXT NOT NULL, content TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS host_keys (host TEXT PRIMARY KEY, key TEXT NOT NULL);
"""


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


class Store:
    def __init__(self, folder=DATA):
        folder.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.db = sqlite3.connect(folder / "netopskit.db", check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;" + SCHEMA)
        self.fernet = Fernet(self._key(folder / "secret.key"))

    @staticmethod
    def _key(path):
        """Clé de chiffrement : créée une fois, lisible par le seul compte du serveur"""
        if not path.exists():
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
                f.write(Fernet.generate_key())
        return path.read_bytes()

    def rows(self, sql, *args):
        with self.lock:
            return [dict(row) for row in self.db.execute(sql, args)]

    def row(self, sql, *args):
        return next(iter(self.rows(sql, *args)), None)

    def run(self, sql, *args):
        with self.lock:
            return self.db.execute(sql, args).lastrowid

    def insert(self, table, **values):
        return self.run(f"INSERT INTO {table} ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})", *values.values())

    def update(self, table, row_id, **values):
        self.run(f"UPDATE {table} SET {', '.join(f'{key} = ?' for key in values)} WHERE id = ?", *values.values(), row_id)

    def encrypt(self, text):
        return self.fernet.encrypt(text.encode()).decode() if text else ""

    def decrypt(self, token):
        if not token:
            return ""
        try:
            return self.fernet.decrypt(token.encode()).decode()
        except InvalidToken:
            raise ValueError("secret illisible : le fichier secret.key a changé, ressaisissez le mot de passe") from None

    def setting(self, key, default=None):
        row = self.row("SELECT value FROM settings WHERE key = ?", key)
        return json.loads(row["value"]) if row else default

    def set_setting(self, key, value):
        self.run("INSERT OR REPLACE INTO settings VALUES (?, ?)", key, json.dumps(value))

    def log_operation(self, kind, target, status, detail):
        self.insert("operations", kind=kind, target=target, status=status, detail=detail[:2000], created_at=now())
        self.run("DELETE FROM operations WHERE id <= (SELECT MAX(id) FROM operations) - 5000")

    # Accès à l'interface : un seul compte
    @staticmethod
    def _digest(password, salt):
        return hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1)

    def set_password(self, password):
        salt = secrets.token_bytes(16)
        self.set_setting("password", [base64.b64encode(part).decode() for part in (salt, self._digest(password, salt))])

    def check_password(self, password):
        salt, digest = (base64.b64decode(part) for part in self.setting("password"))
        return hmac.compare_digest(self._digest(password, salt), digest)

    def init_password(self):
        """Mot de passe imposé par l'environnement, sinon tiré au sort au premier démarrage et renvoyé pour affichage"""
        imposed = os.environ.get("NETOPSKIT_PASSWORD")
        if imposed:
            if not self.setting("password") or not self.check_password(imposed):
                self.set_password(imposed)
        elif not self.setting("password"):
            password = secrets.token_urlsafe(12)
            self.set_password(password)
            return password
        return None

    def new_session(self):
        # Le jeton cite le mot de passe chiffré : en changer ferme toutes les sessions
        return self.fernet.encrypt(self.setting("password")[1].encode()).decode()

    def valid_session(self, token):
        try:
            return self.fernet.decrypt(token.encode(), ttl=SESSION_LIFE).decode() == self.setting("password")[1]
        except (InvalidToken, AttributeError):
            return False


store = Store()
START = time.time()
