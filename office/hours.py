"""Hour book: how long agents really worked on a project, kept permanently and precise enough for a client.

Stricter than the scoreboard. That counts blocks of 5 minutes; here only the time between consecutive log lines counts:
  - gaps longer than 5 minutes are dropped, or 30 minutes if a tool was still running;
  - waiting for you, or for another agent, does not count;
  - if the same piece of work is in two logs (a resumed or copied session), it counts once.
Agents that work in parallel add up; elapsed time (at least one agent busy) is reported separately.

Claude Code deletes logs after 30 days by default. That is why the times are kept here per month in a folder (hours/2026-12.json).
It holds only times and the project folder, no contents. If you delete that folder, hours from deleted logs are gone for good.
"""
from __future__ import annotations

import datetime as dt
import os
import re
import threading
import time

CLAUDE_KEEPS = 30 * 86400
_MONTH = re.compile(r"\d{4}-\d\d\.json")


def log_id(path: str) -> str:
    """Stays the same when a log moves to the archive."""
    parts = path.replace("\\", "/").split("/")
    if parts[-1].startswith("rollout-"):
        return parts[-1][:-6]
    return "/".join(parts[-4:] if "subagents" in parts else parts[-2:])


def _month(sec: float) -> str:
    return time.strftime("%Y-%m", time.localtime(sec))


def midnight(day: dt.date) -> float:
    return time.mktime(day.timetuple())   # local time, so also right on days when the clock changes


def merge(spans) -> list[list[float]]:
    out: list[list[float]] = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


class HourBook:
    def __init__(self, folder: str, load, save):
        self.folder, self._load, self._save = folder, load, save
        self.lock = threading.Lock()
        self.logs: dict = {}      # log -> {k: project folder, s: source, iv: [[from, to] in ms], mine: blocks of 10 min, review: minutes}
        self.dirty: set = set()
        self.meta: dict = {}
        self.refill = False       # a month file was unreadable: fill it again from the logs that still exist
        if not folder:
            return
        os.makedirs(folder, exist_ok=True)
        for name in sorted(os.listdir(folder)):
            if not _MONTH.fullmatch(name):
                continue
            path = os.path.join(folder, name)
            data = load(path)
            if not data and os.path.getsize(path) > 2:
                os.replace(path, f"{path}.broken-{int(time.time())}")   # never write over a damaged file
                self.refill = True
                continue
            for lid, r in data.items():
                e = self.logs.setdefault(lid, {"k": r["k"], "s": r["s"], "sub": r.get("sub", False), "iv": [], "mine": [], "review": []})
                for f in ("iv", "mine", "review"):
                    e[f] += r.get(f, [])
        self.meta = load(os.path.join(folder, "info.json"))

    @staticmethod
    def _by_month(e) -> dict:
        out: dict = {}
        for f, sec in (("iv", lambda x: x[0] / 1000), ("mine", lambda x: x * 600), ("review", lambda x: x * 60)):
            for x in e[f]:
                out.setdefault(_month(sec(x)), {"iv": [], "mine": [], "review": []})[f].append(x)
        return out

    def note(self, path: str, source: str, sub: bool, rec: dict):
        """Takes over the state of one log. What is no longer in a truncated log stays here."""
        if not rec.get("key") or not rec.get("iv"):
            return
        lid, own = log_id(path), not (sub or rec.get("auto"))
        first = rec["iv"][0][0]
        with self.lock:
            old = self.logs.get(lid) or {"iv": [], "mine": [], "review": []}
            new = {"k": rec["key"], "s": source, "sub": sub,
                   "iv": [x for x in old["iv"] if x[1] < first] + [list(x) for x in rec["iv"]],
                   "mine": sorted({b for b in old["mine"] if (b + 1) * 600000 <= first} | set(rec["all_mine"] if own else ())),
                   "review": sorted({m for m in old["review"] if (m + 1) * 60000 <= first} | set(rec["all_review"] if own else ()))}
            if new == {k: old.get(k) for k in new}:
                return
            self.logs[lid] = new
            a, b = self._by_month(old), self._by_month(new)
            moved = old.get("k") != new["k"]
            self.dirty |= {m for m in {*a, *b} if moved or a.get(m) != b.get(m)}

    def save(self):
        if not self.folder:
            return
        with self.lock:
            dirty, self.dirty = self.dirty, set()
            if not dirty:
                return
            files: dict = {m: {} for m in dirty}
            for lid, e in self.logs.items():
                for m, part in self._by_month(e).items():
                    if m in files:
                        files[m][lid] = {"k": e["k"], "s": e["s"], **({"sub": True} if e.get("sub") else {}), **{f: v for f, v in part.items() if v}}
        for m, data in files.items():
            try:
                self._save(os.path.join(self.folder, m + ".json"), data)
            except OSError:
                with self.lock:
                    self.dirty |= dirty         # a full disk, for example: try again next round
                raise

    def first_run_done(self, now: float):
        """Remembers from when the count is certainly complete; before that Claude Code may have deleted logs, even if a few are still there."""
        if self.meta.get("since"):
            return
        since = {}
        for s in ("claude", "codex"):
            starts = [e["iv"][0][0] / 1000 for e in self.logs.values() if e["s"] == s and e["iv"]]
            if starts:
                since[s] = min(starts)
        if "claude" in since:
            since["claude"] = max(since["claude"], now - CLAUDE_KEEPS + 86400)
        self.meta = {"since": {s: time.strftime("%Y-%m-%d", time.localtime(t)) for s, t in since.items()}}
        if self.folder:
            self._save(os.path.join(self.folder, "info.json"), self.meta)

    def report(self, first: dt.date, last: dt.date, picked: set[str], project_id, project_name, now: float | None = None) -> dict:
        """Whole minutes per day and project, so every sum in the overview adds up exactly."""
        now = now or time.time()
        days = [first + dt.timedelta(i) for i in range((last - first).days + 1)]
        edges = [midnight(d) for d in days] + [midnight(last + dt.timedelta(1))]
        lo, hi = edges[0], edges[-1]
        with self.lock:
            logs = [e for e in self.logs.values()
                    if e["iv"] and e["iv"][0][0] / 1000 < hi and max(e["iv"][-1][1] / 1000, (e["mine"] or [0])[-1] * 600 + 600) > lo]
        spans: dict = {}      # project -> {start: end}; a copied piece starts at the same millisecond
        sessions: dict = {}
        own: dict = {}        # minute -> projects you were busy with at that time
        for e in logs:
            p = spans.setdefault(e["k"], {})
            for a, b in e["iv"]:
                if a / 1000 < hi and b / 1000 > lo:
                    p[a] = max(p.get(a, 0), b)
                    if not e["sub"]:
                        sessions.setdefault(e["k"], set()).add(id(e))
            for m in {*(m for b in e["mine"] for m in range(b * 10, b * 10 + 10)), *e["review"]}:
                if lo <= m * 60 < min(hi, now):
                    own.setdefault(m, set()).add(e["k"])

        def split(a, b):
            for i, d in enumerate(days):
                x, y = max(a, edges[i]), min(b, edges[i + 1])
                if y > x:
                    yield d.isoformat(), x, y
        work: dict = {}
        mine: dict = {}
        union = []
        for k, p in spans.items():
            pid = project_id(k)
            for a, b in p.items():
                if pid in picked:
                    union.append((a / 1000, b / 1000))
                for d, x, y in split(a / 1000, b / 1000):
                    work[pid, d] = work.get((pid, d), 0) + y - x
        for m, ks in own.items():
            # busy with several projects in the same minute? then that minute is split: never billed twice
            d = time.strftime("%Y-%m-%d", time.localtime(m * 60))
            for k in ks:
                mine[project_id(k), d] = mine.get((project_id(k), d), 0) + 60 / len(ks)
        keys = {project_id(k): k for k in spans}
        table: dict = {}
        for (pid, d), s in work.items():
            table.setdefault((pid, d), [0, 0])[0] = int(s / 60 + 0.5)
        for (pid, d), s in mine.items():
            table.setdefault((pid, d), [0, 0])[1] = int(s / 60 + 0.5)
        table = {k: v for k, v in table.items() if any(v) and k[0] in keys}
        home = os.path.expanduser("~")
        projects = [{"id": pid, "name": project_name(k), "path": "~" + k[len(home):] if k.startswith(home + "/") else k,
                     "minutes": sum(v[0] for (p, _), v in table.items() if p == pid), "own": sum(v[1] for (p, _), v in table.items() if p == pid),
                     "sessions": len(sessions.get(k, ()))} for pid, k in keys.items()]
        elapsed = sum(min(b, hi) - max(a, lo) for a, b in merge(union) if min(b, hi) > max(a, lo))
        return {"from": first.isoformat(), "to": last.isoformat(), "since": self.meta.get("since") or {},
                "projects": sorted((p for p in projects if p["minutes"] or p["own"]), key=lambda p: (-p["minutes"], p["name"])),
                "rows": [{"day": d, "id": pid, "minutes": v[0], "own": v[1]} for (pid, d), v in sorted(table.items(), key=lambda x: (x[0][1], x[0][0])) if pid in picked],
                "elapsed": int(elapsed / 60 + 0.5)}
