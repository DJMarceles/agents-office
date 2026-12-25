"""Cloud hours: times that cloud sessions reported to your relay themselves, kept for good in cloud-hours.json.

This is a report, not a measurement on this computer. So these hours always have a line of their own and never end up in the measured hours.
The relay keeps the times until they are safely on disk here; only then may it delete them.
The file holds start, end, project name, session number and the link you chose yourself. No contents.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.request

from . import external
from .i18n import t as t_
from .redact import redact

_REF = re.compile(r"session_[A-Za-z0-9]{8,60}")
_PID = re.compile(r"p-[0-9a-f]{10}")


def tidy(rows) -> list:
    """One agent does one thing at a time: what connects becomes one piece, what overlaps counts once."""
    out: list = []
    for a, b, name, ref in sorted(rows, key=lambda r: (r[0], r[1])):
        if out and a <= out[-1][1]:
            if out[-1][2] == name:
                out[-1][1], out[-1][3] = max(out[-1][1], b), out[-1][3] or ref
                continue
            a = out[-1][1]
        if b > a:
            out.append([a, b, name, ref])
    return out


class CloudBook:
    def __init__(self, folder: str, cfg, project_id, load, save):
        self.cfg, self.project_id, self._load, self._save = cfg, project_id, load, save
        self.path = os.path.join(folder, "cloud-hours.json") if folder else ""
        self.lock = threading.Lock()
        self.rows: dict = {}       # agent -> [[from, to, project, ref], ...] in ms
        self.links: dict = {}      # group -> project id you linked it to
        self.since = None          # from when the relay keeps times
        self.state = "off"         # off, ok, memory (the relay cannot store anything), old (the relay does not know this yet), error
        if self.path:
            data = load(self.path)
            if not data and os.path.exists(self.path) and os.path.getsize(self.path) > 2:
                os.replace(self.path, f"{self.path}.broken-{int(time.time())}")   # never write over a damaged file
            self.rows, self.links, self.since = data.get("rows", {}), data.get("links", {}), data.get("since")

    # ---- fetching
    def _call(self, body=None):
        url, token = external.cloud_settings(self.cfg)
        req = urllib.request.Request(url + "/v1/hours", None if body is None else json.dumps(body).encode(),
                                     {"Content-Type": "application/json"})
        req.add_unredirected_header("Authorization", "Bearer " + token)     # never to an address the relay sends us on to
        with urllib.request.urlopen(req, timeout=8) as r:
            return json.loads(r.read(4_000_000))

    def fetch(self):
        if self.cfg.get("sample"):
            self.state = "ok"      # invented hours; the sample mode never goes online
            return
        if not self.path or not self.cfg.get("cloud") or not external.cloud_settings(self.cfg)[0]:
            self.state = "off"
            return
        try:
            for _ in range(30):
                d = self._call()
                shift = int((time.time() - float(d["now"])) * 1000)
                shift = shift if abs(shift) > 60000 else 0    # only for a clock that is really wrong, otherwise every round moves a little
                if self.take(d["rows"], int(d["since"]), shift):
                    self._store()                             # on disk here first; if that fails the relay keeps them
                if d["rows"]:
                    self._call({"epoch": d["epoch"], "until": max(int(r["n"]) for r in d["rows"])})
                self.state = "ok" if d.get("kept") else "memory"
                if not d.get("more"):
                    return
        except Exception as exc:  # noqa: BLE001 - no internet or an older relay: try again next round
            self.state = "old" if getattr(exc, "code", 0) == 404 else "error"

    def take(self, rows, since: int, shift: int = 0) -> bool:
        changed = False
        with self.lock:
            if self.since is None:
                self.since, changed = since, True
            for r in rows:
                a, b, who = int(r["a"]) + shift, int(r["b"]) + shift, str(r["id"])[:80]
                if b <= a:
                    continue
                ref = str(r.get("ref") or "")
                new = [a, b, redact(str(r.get("project") or "")).strip()[:60], ref if _REF.fullmatch(ref) else ""]
                was = self.rows.get(who, [])
                rows_now = tidy([*was, new])
                if rows_now != was:
                    self.rows[who], changed = rows_now, True
        return changed

    def _store(self):
        with self.lock:
            data = {"since": self.since, "links": dict(self.links), "rows": {k: [list(x) for x in v] for k, v in self.rows.items()}}
        if self.path:
            self._save(self.path, data)

    # ---- linking
    def choose(self, group: str, pid: str) -> bool:
        """Links a group of cloud work to a project; empty undoes it."""
        with self.lock:
            if group not in {g for g, *_ in self._grouped()} or pid and not _PID.fullmatch(pid):
                return False
            if pid:
                self.links[group] = pid
            else:
                self.links.pop(group, None)
        self._store()
        return True

    def _grouped(self):
        """(group, name, session, ref, from, to). Work without a name gets the name the same session used longest."""
        by_name: dict = {}
        refs: dict = {}
        for who, rows in self.rows.items():
            s = who.split(":", 1)[0]
            for a, b, name, ref in rows:
                refs[s] = refs.get(s) or ref
                if name:
                    n = by_name.setdefault(s, {})
                    n[name] = n.get(name, 0) + b - a
        for who, rows in self.rows.items():
            s = who.split(":", 1)[0]
            main = max(by_name[s], key=by_name[s].get) if s in by_name else ""
            for a, b, name, _ in rows:
                name = name or main
                yield ("name:" + name.lower() if name else "session:" + s), name, s, refs.get(s, ""), a, b

    # ---- overview
    def report(self, lo: float, hi: float, local: dict) -> list[dict]:
        """Groups of cloud work in this period. local: project name in lower case -> project id of projects on this computer."""
        out: dict = {}
        with self.lock:
            for g, name, s, ref, a, b in self._grouped():
                a, b = max(a / 1000, lo), min(b / 1000, hi)
                if b <= a:
                    continue
                e = out.setdefault(g, {"id": g, "name": name or t_("Cloud work without a name"), "sec": 0.0, "from": a, "last": b, "sessions": set(), "link": ""})
                e["sec"] += b - a
                e["from"], e["last"] = min(e["from"], a), max(e["last"], b)
                e["sessions"].add(s)
                if not name and ref:
                    e["link"] = "https://claude.ai/code/" + ref
            links = dict(self.links)
        res = []
        for g, e in out.items():
            sec, name = e.pop("sec"), e["name"]
            auto = "" if g.startswith("session:") else local.get(name.lower()) or self.project_id("cloud:" + name.lower())
            res.append({**e, "minutes": int(sec / 60 + 0.5), "sessions": len(e["sessions"]), "project": links.get(g) or auto, "chosen": g in links})
        return sorted((e for e in res if e["minutes"]), key=lambda e: (-e["minutes"], e["name"]))
