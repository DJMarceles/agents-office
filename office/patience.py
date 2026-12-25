"""Folders that may keep us waiting, without the office standing still.

macOS asks for permission the first time a program opens Documents, Desktop, Downloads or iCloud Drive. Until you answer, the program
that asked simply stops, and so would the whole office. A network drive that is gone does the same. So everything that opens a project
folder runs on the side: we wait a moment, go on with what we knew, and pick up the answer as soon as it is there.
"""
from __future__ import annotations

import os
import sys
import threading
import time
from contextlib import contextmanager

WAIT = 4.0          # how long a first look may take before we go on without it
_PLACES = (("Documents", "Documents"), ("Desktop", "Desktop"), ("Downloads", "Downloads"), ("Library/Mobile Documents", "iCloud Drive"), ("Library/CloudStorage", "cloud storage"))
_lock = threading.Lock()
_jobs: dict = {}    # (question, folder) -> _Job that has no answer yet
_known: dict = {}   # (question, folder) -> last answer


class _Job:
    def __init__(self, zone: str):
        self.zone, self.since, self.done = zone, time.monotonic(), threading.Event()


def zone(path: str) -> str:
    """The protected place on a Mac that this folder is in; empty for all other folders."""
    if sys.platform != "darwin":
        return ""
    home = os.path.expanduser("~").rstrip("/")
    for folder, name in _PLACES:
        top = f"{home}/{folder}"
        if path == top or path.startswith(top + "/"):
            return name
    parts = path.split("/")
    return "/".join(parts[:3]) if path.startswith("/Volumes/") and len(parts) > 2 else ""


def ask(question: str, path: str, look, default=None, wait: float = WAIT):
    """look(path), but never longer than wait seconds. No answer in time: the previous answer, or default if there is none."""
    key, where = (question, path), zone(path)
    with _lock:
        job = _jobs.get(key)
        if job is None:
            now = time.monotonic()
            if where and any(j.zone == where and now - j.since > WAIT for j in _jobs.values()):
                return _known.get(key, default)        # one question about this place is enough
            job = _jobs[key] = _Job(where)
            threading.Thread(target=_look, args=(key, job, look), daemon=True).start()
    left = wait - (time.monotonic() - job.since)
    if left > 0:
        job.done.wait(left)
    with _lock:
        return _known.get(key, default)


def _look(key, job: _Job, look):
    try:
        answer = (look(key[1]),)
    except Exception:  # noqa: BLE001 - no permission, for example: then we keep what we knew
        answer = ()
    with _lock:
        if answer:
            _known[key] = answer[0]
        _jobs.pop(key, None)
    job.done.set()


def waiting(longer_than: float = 6.0) -> list[str]:
    """The protected places that have kept us waiting for a while: most likely macOS is asking you something."""
    now = time.monotonic()
    with _lock:
        return sorted({j.zone for j in _jobs.values() if j.zone and now - j.since > longer_than})


@contextmanager
def watched(question: str, path: str):
    """For work that already has a thread of its own, such as the iPhone widget: count it as waiting if it takes long."""
    key = (question, path)
    with _lock:
        job = _jobs[key] = _Job(zone(path))
    try:
        yield
    finally:
        with _lock:
            _jobs.pop(key, None)
        job.done.set()
