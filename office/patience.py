"""Folders that may keep us waiting, without the office standing still.

macOS asks for permission the first time a program opens Documents, Desktop, Downloads or iCloud Drive. Until you answer, the program
that asked simply stops, and so would the whole office. A network drive that is gone does the same. So everything that opens a project
folder runs on the side: we wait a moment, go on with what we knew, and pick up the answer as soon as it is there.
"""
from __future__ import annotations

import errno
import os
import stat
import sys
import threading
import time
from contextlib import contextmanager

WAIT = 4.0          # how long a first look may take before we go on without it
_PLACES = (("Documents", "Documents"), ("Desktop", "Desktop"), ("Downloads", "Downloads"), ("Library/Mobile Documents", "iCloud Drive"), ("Library/CloudStorage", "cloud storage"))
_ANSWERS = (errno.ENOENT, errno.ENOTDIR, errno.ELOOP, errno.ENAMETOOLONG, errno.EACCES, errno.EPERM)     # not there, or not for us
_lock = threading.Lock()
_jobs: dict = {}    # (question, folder) -> _Job that has no answer yet
_known: dict = {}   # (question, folder) -> last answer


class _Job:
    def __init__(self, zone: str, slow: float = 0.0):
        self.zone, self.slow, self.since, self.done = zone, slow, time.monotonic(), threading.Event()

    def stuck(self, after: float) -> bool:
        """Busy for longer than this? Work that may take a while, such as git in a large project, gets the time it needs."""
        return time.monotonic() - self.since > max(after, self.slow)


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


def ask(question: str, path: str, look, default=None, wait: float = WAIT, slow: float = 0.0):
    """look(path), but never longer than wait seconds. No answer in time: the previous answer, or default if there is none.
    slow: so many seconds are normal for this work, and do not mean that the place itself does not answer."""
    key, where = (question, path), zone(path)
    with _lock:
        job = _jobs.get(key)
        if job is None:
            if where and any(j.zone == where and j.stuck(WAIT) for j in _jobs.values()):
                return _known.get(key, default)        # one question about this place is enough
            job = _jobs[key] = _Job(where, max(slow, wait if wait > WAIT else 0))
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


def kind(path: str) -> str:
    """"dir", "file" or "" for nothing we can see. os.path.isdir also says no when a network drive gives an error;
    that is no answer, so here the error goes on to ask(), which keeps what we knew."""
    try:
        mode = os.stat(path).st_mode
    except ValueError:
        return ""
    except OSError as exc:
        if exc.errno in _ANSWERS:
            return ""
        raise
    return "dir" if stat.S_ISDIR(mode) else "file" if stat.S_ISREG(mode) else ""


def waiting(longer_than: float = 6.0) -> list[str]:
    """The protected places that have kept us waiting for a while: most likely macOS is asking you something."""
    with _lock:
        return sorted({j.zone for j in _jobs.values() if j.zone and j.stuck(longer_than)})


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
