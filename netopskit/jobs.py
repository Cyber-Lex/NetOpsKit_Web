"""Diffusion en direct vers les navigateurs, et opérations longues suivies par un journal"""
import asyncio
import itertools
import json
import threading
import time
from collections import OrderedDict

from .store import store


class Hub:
    """Envoie chaque événement à tous les navigateurs connectés, depuis n'importe quel thread"""
    def __init__(self):
        self.loop = None
        self.clients = set()

    def publish(self, event, **data):
        if self.loop and self.clients:
            self.loop.call_soon_threadsafe(self._send, json.dumps({"event": event, **data}))

    def _send(self, message):
        for queue in list(self.clients):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:  # Navigateur en retard : il se reconnectera et rechargera l'état
                self.clients.discard(queue)
                queue.get_nowait()
                queue.put_nowait(None)


hub = Hub()


class Cancelled(Exception):
    pass


class Job:
    MAX_LINES = 5000

    def __init__(self, job_id, kind, title, target):
        self.id, self.kind, self.title, self.target = job_id, kind, title, target
        self.status, self.message, self.percent, self.result = "running", "", 0, None
        self.started = time.time()
        self.lines, self.count = [], 0
        self.cancelled = False
        self.on_cancel = None

    def summary(self):
        return {key: getattr(self, key) for key in ("id", "kind", "title", "target", "status", "message", "percent", "started", "result")}

    def log(self, message, level="info"):
        self.count += 1
        line = {"n": self.count, "time": time.strftime("%H:%M:%S"), "level": level, "text": message}
        self.lines.append(line)
        del self.lines[:-self.MAX_LINES]
        hub.publish("job_log", id=self.id, line=line)

    def progress(self, percent, result=None):
        percent = int(percent)
        if percent != self.percent or result is not None:
            self.percent = percent
            self.result = result if result is not None else self.result
            hub.publish("job", job=self.summary())

    def check(self):
        if self.cancelled:
            raise Cancelled

    def cancel(self):
        self.cancelled = True
        if self.on_cancel:
            self.on_cancel()


class Jobs:
    KEEP = 200

    def __init__(self):
        self.jobs = OrderedDict()
        self.ids = itertools.count(1)
        self.lock = threading.Lock()
        self.slots = threading.Semaphore(5)  # Équipements traités en même temps

    def start(self, kind, title, target, work, exclusive=True):
        """Lance work(job) dans un thread ; son retour est le compte rendu, son exception l'échec"""
        with self.lock:
            if exclusive and any(job.target == target and job.status == "running" and job.kind != "scan" for job in self.jobs.values()):
                raise ValueError(f"une opération est déjà en cours sur {target}")
            job = Job(next(self.ids), kind, title, target)
            self.jobs[job.id] = job
            for old in [j for j in self.jobs.values() if j.status != "running"][:max(0, len(self.jobs) - self.KEEP)]:
                del self.jobs[old.id]
        hub.publish("job", job=job.summary())
        threading.Thread(target=self._run, args=(job, work), daemon=True).start()
        return job

    def _run(self, job, work):
        with self.slots:
            try:
                job.check()
                job.message = work(job) or "Terminé"
                job.status, job.percent = "success", 100
            except Cancelled:
                job.status, job.message = "error", "Annulé"
            except Exception as e:
                job.status, job.message = "error", str(e) or type(e).__name__
        job.log(job.message, "success" if job.status == "success" else "error")
        store.log_operation(job.kind, job.target, job.status, job.message)
        hub.publish("job", job=job.summary())


jobs = Jobs()
