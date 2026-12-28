"""On leave and on holiday: every project the office knows but no longer shows, with what you need to go on with it.

The sources are only things the office already has: the counts of the scoreboard, the hour book, the reported cloud hours and the last
report of your bots. No extra log is read; only when you click Come back does the office look into that one conversation.

A project is in exactly one place: in the office, just finished (today, but no longer in view), on leave (1 to 7 days silent), on
holiday, automatic (you never typed anything there) or done. Whether something is done is in no log at all: you say so. If work comes
in after that, the mark lapses by itself. leave.json holds only your choices, your own links and the last report per bot. Nothing is deleted.
"""
from __future__ import annotations

import os
import re
import secrets
import threading
import time
from urllib.parse import urlparse

from . import gitinfo, patience
from .config import ignored
from .hours import log_id
from .i18n import t as t_
from .names import clean
from .redact import home_short
from .state import folder_name, is_subagent_path, parse_file, project_id, project_name, session_uid

DAY = 86400
HOLIDAY = 7 * DAY
SHOWN = 6                       # conversations per project in the list
FRESH = 30.0                    # how long the sum for the numbers on the board stays good
HOSTS = {"claude.ai", "chatgpt.com", "grok.com", "meta.ai"}
_ID = re.compile(r"p-[0-9a-f]{10}|l-[0-9a-f]{10}")


def question() -> str:
    """What is ready in a new conversation if the old one is gone. You read it and send it yourself."""
    return t_("Find out where we left off in this project. Look at the files and the latest changes, sum up briefly what is finished and what is still open, and suggest the next step. Do not change anything yet.")


def good_link(url) -> bool:
    """Only plain https addresses of the makers of your agents."""
    if not isinstance(url, str) or len(url) > 400 or not url.isascii() or any(c.isspace() or not c.isprintable() or c == "\\" for c in url):
        return False
    try:
        u = urlparse(url)
        return u.scheme == "https" and u.netloc.lower().removeprefix("www.") in HOSTS
    except ValueError:
        return False


def _there(folder: str | None) -> bool:
    """Does this folder still exist? As long as it does not answer we do not say that it is gone."""
    return bool(folder) and patience.ask("is_dir", folder, lambda p: patience.kind(p) == "dir", True)


class Leave:
    def __init__(self, cfg: dict, stats, load, save):
        self.cfg, self.stats, self._save = cfg, stats, save
        folder = cfg.get("hours_dir") or ""
        self.path = os.path.join(folder, "leave.json") if folder else ""
        self.lock = threading.Lock()
        data = load(self.path) if self.path else {}
        if not data and self.path and os.path.exists(self.path) and os.path.getsize(self.path) > 2:
            os.replace(self.path, f"{self.path}.broken-{int(time.time())}")      # keep it, do not overwrite
        part = {k: data.get(k) if isinstance(data.get(k), dict) else {} for k in ("done", "links", "bots")}
        self.done = {k: float(t) for k, t in part["done"].items() if _ID.fullmatch(k) and isinstance(t, (int, float))}
        self.links = {k: v for k, v in part["links"].items() if _ID.fullmatch(k) and isinstance(v, dict) and good_link(v.get("url")) and clean(v.get("name"))
                      and isinstance(v.get("t", 0), (int, float))}
        self.bots = {k: v for k, v in part["bots"].items() if isinstance(v, dict) and isinstance(v.get("t"), (int, float)) and clean(v.get("name"))}
        self._sum: tuple = (0.0, {})

    def _store(self):
        if self.path:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            self._save(self.path, {"done": self.done, "links": self.links, "bots": self.bots})

    # ---- collecting
    def note_bots(self, bots):
        """The relay forgets a bot after a day; here we keep when it last reported."""
        with self.lock:
            changed = False
            for b in bots:
                if b.get("place") == "cloud" and b.get("last_t") and b["last_t"] > self.bots.get(b["id"], {}).get("t", 0) + 600:
                    self.bots[b["id"]] = {"name": b["name"], "t": b["last_t"]}
                    changed = True
            if changed:
                self._store()

    def _source(self, path: str) -> str:
        top = os.path.dirname((self.cfg.get("codex_sessions_dir") or "").rstrip("/"))
        return "codex" if top and path.startswith(top + "/") else "claude"

    def projects(self, now: float) -> dict:
        """project id -> everything we know about that project. Costs no disk; at most once per half minute."""
        t, out = self._sum
        if out and now - t < FRESH:
            return out
        out = {}

        def project(key, name=""):
            return out.setdefault(project_id(key), {"id": project_id(key), "key": key, "name": project_name(key, name), "last": 0.0, "count": 0,
                                                    "typed": False, "sure": True, "sessions": []})
        s, seen = self.stats, set()
        with s.lock:
            files = list(s.files.items())
        for path, r in files:
            seen.add(log_id(path))
            if not r.get("key") or not r.get("last") or is_subagent_path(path) or ignored(self.cfg, r.get("cwd")):
                continue
            p = project(r["key"])
            own = not r.get("auto")
            p["last"] = max(p["last"], r["last"])
            if own:
                p["count"] += 1
                p["typed"] = p["typed"] or bool(r.get("all_mine") or r.get("mine"))
                p["sure"] = p["sure"] and "all_mine" in r         # a count by an older version does not say whether you typed
                p["sessions"].append({"path": path, "kind": self._source(path), "last": r["last"], "cwd": r.get("cwd"),
                                      "stopped": r.get("ended") is False})
        with s.book.lock:
            old = [(lid, e["k"], e["iv"][-1][1] / 1000, bool(e["mine"]), e.get("sub")) for lid, e in s.book.logs.items() if e["iv"]]
        for lid, key, last, typed, sub in old:
            if sub or ignored(self.cfg, key):
                continue
            p = project(key)
            p["last"], p["typed"] = max(p["last"], last), p["typed"] or typed
            if lid not in seen:
                p["sure"] = p["sure"] and typed
                p["count"] += typed
        # cloud work belongs to the project with the same folder or name, unless you linked it to another one yourself
        by_name = {}
        for call in (lambda q: q["name"], lambda q: folder_name(q["key"])):
            for p in sorted(out.values(), key=lambda q: q["last"]):
                by_name[call(p).lower()] = p["id"]
        clouds = s.clouds
        with clouds.lock:
            rows, links = list(clouds._grouped()), dict(clouds.links)
        for group, name, sid, ref, _a, b in rows:
            pid = links.get(group) or by_name.get(name.lower())
            if name or pid:
                p = out[pid] if pid in out else project("cloud:" + name.lower(), name) if name else None
            else:                                             # without a name: every session apart, otherwise it gets lost
                p = project("cloud:session " + sid[:8], t_("Cloud work without a name, {when}", when=time.strftime("%d-%m %H:%M", time.localtime(b / 1000))))
            if p is None:
                continue
            p["last"], p["typed"] = max(p["last"], b / 1000), True
            mine = next((q for q in p["sessions"] if q.get("sid") == sid), None)
            if mine:
                mine["last"], mine["ref"] = max(mine["last"], b / 1000), mine["ref"] or ref
            else:
                p["count"] += 1
                p["sessions"].append({"sid": sid, "ref": ref, "kind": "claude", "cloud": True, "last": b / 1000, "stopped": False})
        for p in out.values():
            p["sessions"].sort(key=lambda q: q["last"], reverse=True)
        self._sum = (now, out)
        return out

    def refresh(self):
        """A project got another name: use it everywhere at once."""
        self._sum = (0.0, {})

    def status(self, p: dict, present: set, now: float) -> str:
        if p["id"] in present:
            return "office"
        if p["last"] <= self.done.get(p["id"], 0):
            return "done"
        if not p["typed"] and p["sure"]:
            return "auto"
        silent = now - p["last"]
        return "holiday" if silent >= HOLIDAY else "leave" if silent >= DAY else "just"      # just = today, but out of view (cloud work after 6 hours)

    @staticmethod
    def present(st: dict) -> set:
        """What is in the office now: every project on the project board."""
        return {b["id"] for b in st.get("board") or ()}

    def counts(self, st: dict, now: float) -> dict:
        n = {"leave": 0, "holiday": 0}
        here = self.present(st)
        with self.lock:
            for p in self.projects(now).values():
                s = self.status(p, here, now)
                if s in n:
                    n[s] += 1
        return n

    # ---- the list
    @staticmethod
    def _how(s: dict) -> str:
        """What Come back does for this conversation."""
        if s.get("cloud"):
            return "cloud"
        if not os.path.exists(s["path"]) or s["kind"] == "claude" and not _there(s["cwd"]):
            return "new"
        return "codex" if s["kind"] == "codex" else "resume"

    def _row(self, p: dict, status: str) -> dict:
        cloud, here = p["key"].startswith("cloud:"), _there(p["key"])
        sessions = []
        for s in p["sessions"][:SHOWN]:
            how = self._how(s)
            sessions.append({"id": s.get("sid") or session_uid(s["kind"], s["path"]), "kind": s["kind"], "cloud": bool(s.get("cloud")), "last": s["last"],
                             "gone": how == "new" and not os.path.exists(s["path"]), "stopped": s["stopped"],
                             "how": how if how == "cloud" or here else "gone",
                             "link": ("https://claude.ai/code/" + s["ref"] if s["ref"] else "https://claude.ai/code") if how == "cloud" else ""})
        return {"id": p["id"], "name": p["name"], "status": status, "last": p["last"], "sessions_total": p["count"], "sessions": sessions,
                "path": t_("in the cloud") if cloud else home_short(p["key"]), "missing": not cloud and not here,
                "how": sessions[0]["how"] if sessions else "new" if here else "gone", "link": sessions[0]["link"] if sessions else "",
                "stopped": bool(sessions and sessions[0]["stopped"]), "dirty": None}

    def listing(self, st: dict, now: float | None = None) -> dict:
        now, here = now or time.time(), self.present(st)
        with self.lock:
            rows = [(p, self.status(p, here, now)) for p in self.projects(now).values()]
            links = [{"id": k, "name": v["name"], "link": v["url"], "status": "done" if k in self.done else "own", "last": v.get("t", 0)} for k, v in self.links.items()]
            bots = [{"id": k, "kind": "bot", "name": v["name"], "last": v["t"]} for k, v in self.bots.items() if k not in {b["id"] for b in st.get("bots") or ()}]
        out = [self._row(p, s) for p, s in rows if s != "office"]
        keys = {p["id"]: p["key"] for p, _ in rows}
        info = gitinfo.repo_infos([keys[r["id"]] for r in out if r["status"] in ("leave", "holiday") and not keys[r["id"]].startswith("cloud:")])
        for r in out:
            r["dirty"] = (info.get(keys[r["id"]]) or {}).get("dirty")      # None = unknown, which is not the same as nothing
        out.sort(key=lambda r: (not (r["stopped"] or r["dirty"]), -r["last"]))
        since = self.stats.clouds.since
        return {"ready": self.stats.ready, "now": now, "present": len(here), "rows": out, "links": sorted(links, key=lambda x: -x["last"]), "bots": bots,
                "cloud_since": since / 1000 if since else None}

    # ---- choices
    def mark(self, pid, done: bool) -> bool:
        if not isinstance(pid, str) or not _ID.fullmatch(pid):
            return False
        with self.lock:
            if pid not in self.links and pid not in self.projects(time.time()):
                return False
            if done:
                self.done[pid] = time.time()
            else:
                self.done.pop(pid, None)
            self._store()
        return True

    def add(self, name, url) -> bool:
        if not clean(name) or not good_link(url) or len(self.links) >= 200:
            return False
        with self.lock:
            self.links["l-" + secrets.token_hex(5)] = {"name": clean(name), "url": url, "t": time.time()}
            self._store()
        return True

    # ---- coming back
    def target(self, pid, session=None) -> dict | None:
        """Which conversation or folder belongs to these ids? The browser only knows the ids, never a path."""
        with self.lock:
            p = self.projects(time.time()).get(str(pid))
        if not p or p["key"].startswith("cloud:"):
            return None
        local = [s for s in p["sessions"] if not s.get("cloud")]
        if session is None:
            s = local[0] if local else None
        else:
            s = next((q for q in local if session_uid(q["kind"], q["path"]) == str(session)), None)
            if s is None:
                return None
        out = {"folder": p["key"], "kind": s["kind"] if s else "claude", "agent": None, "ask": question()}
        if s and self._how(s) != "new":
            sess = parse_file({"path": s["path"], "source": s["kind"]}, int(self.cfg.get("tail_bytes", 524288)))
            if sess and sess.get("session_id"):
                out["agent"] = {"kind": s["kind"], "cwd": sess.get("cwd") or s["cwd"], "resume_id": sess["session_id"]}
        return out
