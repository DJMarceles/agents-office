"""Builds the live office state from all sources."""
from __future__ import annotations

import hashlib
import os
import re
import threading
import time

from . import bots as bots_mod
from . import external, gitinfo, opener, patience, procs, stats
from .claude import is_subagent_path, parse_claude
from .codex import parse_codex
from .config import ignored
from .events import iso, last_tool_event, public_events
from .i18n import t as t_
from .names import NameBook
from .redact import home_short, short
from .tail import cached_parse

PARSERS = {"claude": parse_claude, "codex": parse_codex}
ROLE = {"claude": "reviewer", "codex": "builder"}
ROLE_NAME = {"reviewer": "Claude Reviewer", "builder": "Codex Builder", "director": "Director", "specialist": "Specialist"}


_scan_cache: dict = {}
_scan_lock = threading.Lock()
SCAN_TTL = 5.0          # walk the whole tree at most every 5 s; known recent logs every time
RECENT = 2 * 86400


def _walk(top):
    """os.walk that follows symlinks (some people link their log folders) without ending up in a loop."""
    seen = set()
    for root, dirs, files in os.walk(top, followlinks=True):
        real = os.path.realpath(root)
        if real in seen:
            dirs[:] = []
            continue
        seen.add(real)
        yield root, files


def _walk_logs(cfg) -> list[dict]:
    out = []
    cdir = cfg.get("claude_projects_dir")
    if cdir and os.path.isdir(cdir):
        for root, files in _walk(cdir):
            sub = is_subagent_path(root + "/")
            for n in files:
                if n.endswith(".jsonl") and (not sub or n.startswith("agent-")):
                    # older versions put agent-*.jsonl loose in the project folder: those are already part of the main session
                    if not sub and n.startswith("agent-"):
                        continue
                    out.append({"source": "claude", "path": os.path.join(root, n), "sub": sub})
    xdir = cfg.get("codex_sessions_dir")
    if xdir and os.path.isdir(xdir):
        for root, files in _walk(xdir):
            out.extend({"source": "codex", "path": os.path.join(root, n), "sub": False} for n in files if n.endswith(".jsonl"))
    for f in out:
        _stat(f)
    return out


def _stat(f):
    try:
        st = os.stat(f["path"])
        f["mtime"], f["size"] = st.st_mtime, st.st_size
    except OSError:
        f["mtime"], f["size"] = 0, 0


def discover_files(cfg) -> list[dict]:
    """All log files (subagents included), newest first."""
    key = (cfg.get("claude_projects_dir"), cfg.get("codex_sessions_dir"))
    now = time.time()
    with _scan_lock:
        hit = _scan_cache.get(key)
        if hit and now - hit[0] < SCAN_TTL:
            files = hit[1]
            for f in files:
                if now - f["mtime"] < RECENT:
                    _stat(f)
        else:
            files = _walk_logs(cfg)
            _scan_cache[key] = (now, files)
        return sorted((dict(f) for f in files), key=lambda f: f["mtime"], reverse=True)


def main_files(cfg) -> list[dict]:
    """Main sessions only (for the replay)."""
    return [f for f in discover_files(cfg) if not f["sub"]]


def parse_file(f, max_bytes):
    return cached_parse(f["path"], max_bytes, PARSERS[f["source"]], f["source"])


# Working folders of helper programs (…/name/projects/<long hash>/…) belong to that program, not each to a project of its own.
_HASHED = re.compile(r"(.+?)(?:/(?:projects|workspaces))?/[0-9a-f]{32,}(?:/|$)")


def project_key(cwd: str | None, sure: bool = False) -> str | None:
    if not cwd:
        return None
    m = _HASHED.match(cwd)
    if m:
        return m.group(1)
    return gitinfo.find_root(cwd, sure) or cwd.rstrip("/") or "/"


_names: NameBook | None = None      # your own names; set by StateBuilder
_studio = None                      # does this project belong in the music studio? Set by StateBuilder as well


def project_name(path: str, reported: str = "") -> str:
    """The name you see. reported: what a cloud session called the project."""
    return (_names.name(path) if _names else "") or reported or folder_name(path)


def is_studio(path: str) -> bool:
    return bool(_studio and _studio(path))


def folder_name(path: str) -> str:
    """The name of the folder. Cloud work and categories are matched on this, so a new name never breaks a link."""
    if path.startswith("cloud:"):
        return path[6:]
    home = os.path.expanduser("~")
    if path == home:
        return t_("home folder")
    name = os.path.basename(path.rstrip("/"))
    if name.startswith("g-p-") and ".chatgpt-projects" in path:
        return "ChatGPT project"
    return name or path


def project_id(path: str) -> str:
    return "p-" + hashlib.sha1(path.encode()).hexdigest()[:10]


def session_uid(source: str, path: str) -> str:
    return f"{source}-" + hashlib.sha1(path.encode()).hexdigest()[:12]


WORK = ("reading", "coding", "testing", "running")


def session_status(sess, now, alive: bool, active_s: float, *, others: bool = False,
                   long_s: float = 10800, waiting_s: float = 900) -> tuple[str, str]:
    """(status, activity) with status active/waiting/idle.

    alive  = there is a live process that belongs to this session
    others = processes of the same kind are running, but none can be linked to this session
    A turn that is still open according to the log stays 'active', even if the log is silent for minutes
    (long build, long thinking step, waiting for a subagent). Without evidence that expires quickly.
    """
    evs = sess["events"]
    if not evs:
        return "idle", "idle"
    last = evs[-1]
    age = now - (sess["last_t"] or 0)
    tool = last_tool_event(evs)
    known = "open_tool" in sess
    open_tool = sess.get("open_tool")
    if last["kind"] == "done":
        return "idle", "idle"
    asking = open_tool["kind"] == "waiting" if open_tool else (last["kind"] == "waiting" and not known)
    if asking:
        return ("waiting", "waiting") if alive or age < waiting_s else ("idle", "idle")
    ended = bool(sess.get("end_turn")) and last["kind"] == "message"
    if ended and not sess.get("end_sure", True) and age < 20:
        ended = False  # text without a stop reason: a tool call may still follow
    if ended:
        if sess.get("sub") or sess["source"] != "claude":
            return "idle", "idle"
        return ("waiting", "waiting") if alive and age < waiting_s else ("idle", "idle")
    limit = long_s if alive else max(600.0, active_s) if others else active_s
    if age >= limit:
        return "idle", "idle"
    if open_tool:
        return "active", open_tool["kind"] if open_tool["kind"] in WORK else "running"
    if known:  # no open call: the model is thinking or writing
        if tool and tool["kind"] in WORK and now - tool["t"] < 20:
            return "active", tool["kind"]
        return "active", "thinking"
    return "active", last["kind"] if last["kind"] in WORK else "running"


def status_reason(sess, status: str, proc, others: bool) -> str:
    """One sentence on why this status holds; only facts from the log and the process table."""
    who = t_("process {pid} is alive", pid=proc["pid"]) if proc else t_("no process linked to it") if others else t_("no live process found")
    if status == "active":
        if sess.get("open_tool"):
            return t_("A tool call has started and has no result in the log yet; {who}.", who=who)
        return t_("The turn is still open in the log; {who}.", who=who)
    if status == "waiting":
        return t_("A question for you is open; {who}." if sess.get("open_tool") else "The turn is finished, it is your move; {who}.", who=who)
    if sess.get("turn_open") and sess["events"] and sess["events"][-1]["kind"] != "done":
        return t_("The turn was never closed, but there is no recent evidence of work; {who}.", who=who)
    return t_("The last turn is finished.")


def _last_test(evs):
    for e in reversed(evs):
        if e["kind"] == "testing":
            return e
    return None


class StateBuilder:
    def __init__(self, cfg):
        global _names, _studio
        self.cfg = cfg
        self.names = _names = NameBook(cfg, project_id)
        self._lock = threading.Lock()
        self._cached = (0.0, None)
        self._keep: dict = {}
        self.priv: dict = {}  # paths and processes behind the ids; never leaves the server
        self._ext = external.External(cfg)
        self.stats = stats.Stats(cfg, discover_files, lambda cwd: project_key(cwd, sure=True), project_name, project_id, folder_name, self.names) if cfg.get("stats") else None
        self.leave = None
        if self.stats:
            from .leave import Leave      # only here: that file uses this one
            self.leave = Leave(cfg, self.stats, stats.load_json, stats.save_json)
        _studio = self.studio
        if self.stats:
            self.stats.run()

    def studio(self, key: str) -> bool:
        return self.names.studio(key, folder_name(key), project_name(key), self.stats.part_of(key) if self.stats else "")

    def change(self, pid: str, name=None, space=None) -> bool:
        """Keeps your own name or kind of space and shows it everywhere at once."""
        ok = self.names.set_name(pid, name) if name is not None else self.names.set_space(pid, space)
        if ok:
            if self.stats and self.stats.ready:
                self.stats.summarize()
            if self.leave:
                self.leave.refresh()
            with self._lock:
                self._cached = (0.0, None)
        return ok

    def recall(self, pid, session=None) -> str:
        """Call an agent back from leave. If its conversation is still open somewhere, that window comes to the front."""
        t = self.leave.target(pid, session) if self.leave else None
        a = (t or {}).get("agent")
        live = {}
        if a and a["kind"] == "claude":
            running = procs.live_processes()
            its = procs.session_pids(self.cfg.get("claude_projects_dir"), running).get(a["resume_id"])
            live = next(({k: p.get(k) for k in ("pid", "tty", "host")} for p in running if p["pid"] == its), {})
        return opener.recall(t, live)

    def get(self, max_age: float = 1.0) -> dict:
        with self._lock:
            t, st = self._cached
            if st is not None and time.time() - t < max_age:
                return st
            priv: dict = {}
            st = build_state(self.cfg, keep=self._keep, ext=self._ext.snapshot(), priv=priv, studio=self.studio)
            self.priv = priv
            if self.stats:
                self.stats.note_cloud([a for a in st["agents"] if a["place"] == "cloud"], st["now"])
                st["stats"] = self.stats.result if self.stats.ready else {"loading": True}
                try:
                    self.leave.note_bots(st["bots"])
                    st["leave"] = self.leave.counts(st, st["now"]) if self.stats.ready else None
                except Exception as exc:  # noqa: BLE001 - this board must never stop the office
                    st["leave"] = None
                    print(f"Leave not updated: {type(exc).__name__}", flush=True)
            st["blocked"] = patience.waiting()
            self._cached = (time.time(), st)
            return st


ROOMS = "#rooms"  # key in keep: which projects have a room right now


def build_state(cfg, now: float | None = None, keep: dict | None = None, ext: dict | None = None, priv: dict | None = None,
                studio=lambda key: False) -> dict:
    """keep: project -> last time busy; keeps a room open a little longer so the office does not jump around.
    studio: does this project belong in the music studio?
    ext: snapshot of external.External (Claude Code itself, Codex cloud, cloud agents)."""
    ext = ext or {}
    now = now or time.time()
    keep = keep if keep is not None else {}
    priv = priv if priv is not None else {}
    priv["agents"] = {}
    active_s = float(cfg.get("active_seconds", 90))
    long_s = float(cfg.get("long_turn_seconds", 10800))
    waiting_s = float(cfg.get("waiting_seconds", 900))
    horizon = now - float(cfg.get("visible_hours", 24)) * 3600
    files = discover_files(cfg)
    live = procs.live_processes()
    by_pid = {p["pid"]: p for p in live}
    pid_of = procs.session_pids(cfg.get("claude_projects_dir"), live)
    source_info = {"claude": {"files": 0, "dir": home_short(cfg.get("claude_projects_dir"))},
                   "codex": {"files": 0, "dir": home_short(cfg.get("codex_sessions_dir"))}}
    for f in files:
        if not f["sub"]:
            source_info[f["source"]]["files"] += 1

    projects: dict[str, dict] = {}

    def ensure_project(path):
        if path not in projects:
            projects[path] = {"id": project_id(path), "name": project_name(path), "path": home_short(path),
                              "branch": None, "dirty": None, "last_commit": None, "last_activity": None,
                              "agents": 0, "active": 0, "waiting": 0, "overflow": 0, "_path": path}
        return projects[path]

    parsed = []
    for f in files:
        if f["mtime"] < horizon:
            break
        sess = parse_file(f, int(cfg.get("tail_bytes", 524288)))
        if sess and sess["events"] and not ignored(cfg, sess.get("cwd")):
            parsed.append((f, sess))

    # Link processes: first the certain ones (session id), then by working folder. A process that was started
    # after the last log entry cannot have run that session.
    proc_of: dict[int, dict] = {}
    used = set()
    for i, (f, sess) in enumerate(parsed):
        pid = pid_of.get(sess["session_id"]) if f["source"] == "claude" and not sess["sub"] else None
        if pid in by_pid and pid not in used:
            proc_of[i] = by_pid[pid]
            used.add(pid)
    known_pids = set(pid_of.values())
    proc_key = {p["pid"]: project_key(p["cwd"]) for p in live if p["cwd"]}
    for i, (f, sess) in enumerate(parsed):
        if i in proc_of or sess["sub"]:
            continue
        cwd, pkey = sess.get("cwd"), project_key(sess.get("cwd"))
        for p in live:
            if p["kind"] != f["source"] or p["pid"] in used or p["pid"] in known_pids or p.get("host") or not cwd or not p["cwd"]:
                continue
            if (p["cwd"] == cwd or proc_key.get(p["pid"]) == pkey) and p.get("started", 0) <= (sess["last_t"] or 0) + 5:
                proc_of[i] = p
                used.add(p["pid"])
                break
    hosts = [p for p in live if p.get("host")]
    parent_proc = {parsed[i][1]["session_id"]: p for i, p in proc_of.items()}

    agents = []
    for i, (f, sess) in enumerate(parsed):
        proc = proc_of.get(i)
        if proc is None and sess["sub"]:
            proc = parent_proc.get(sess.get("parent_id"))
        if proc is None and f["source"] == "codex" and sess.get("turn_open"):
            proc = next((h for h in hosts if h.get("started", 0) <= (sess["last_t"] or 0) + 5), None)
        if proc is None and (sess["last_t"] or f["mtime"]) < horizon:
            continue  # an old conversation that you only opened for a moment is not work yet
        others = any(p["kind"] == f["source"] and p["pid"] not in used for p in live)
        status, activity = session_status(sess, now, bool(proc), active_s, others=others, long_s=long_s, waiting_s=waiting_s)
        reason = status_reason(sess, status, proc, others)
        if f["source"] == "claude" and not sess["sub"]:
            own = external.local_status(ext, sess["session_id"], sess["last_t"] or 0, now, waiting_s, status, activity)
            if own:
                status, activity, reason = own
        if sess["sub"] and status == "idle":
            continue  # a finished subagent no longer exists
        evs = sess["events"]
        tool = sess.get("open_tool") or last_tool_event(evs)
        test = _last_test(evs)
        pkey = project_key(sess.get("cwd"))
        proj = ensure_project(pkey) if pkey else None
        if proj:
            proj["last_activity"] = max(proj["last_activity"] or 0, sess["last_t"] or 0)
        role = ROLE[f["source"]]
        brand = "Claude" if f["source"] == "claude" else "Codex"
        uid = session_uid(f["source"], f["path"])
        priv["agents"][uid] = {"kind": f["source"], "cwd": sess.get("cwd"), "resume_id": sess.get("parent_id") if sess["sub"] else sess["session_id"],
                               **({k: proc.get(k) for k in ("pid", "tty", "host")} if proc else {})}
        agents.append({
            "id": uid, "open": opener.how(priv["agents"][uid]),
            "kind": f["source"], "role": role, "role_name": f"{brand} subagent" if sess["sub"] else ROLE_NAME[role],
            "sub": sess["sub"], "parent_session": sess.get("parent_id"),
            "name": brand + (" subagent" if sess["sub"] else "") + (f" · {proj['name']}" if proj else ""),
            "project": proj["id"] if proj else None, "project_name": proj["name"] if proj else None,
            "status": status, "activity": activity,
            "tool": tool["tool"] if tool else "", "target": tool["target"] if tool else "",
            "tool_t": tool["t"] if tool else None,
            "open_since": sess["open_tool"]["t"] if status == "active" and sess.get("open_tool") else None,
            "reason": reason, "place": "local",
            "test_result": test.get("result") if test else None,
            "test_t": test["t"] if test else None,
            "branch": sess.get("branch"), "model": short(sess.get("model"), 30) if sess.get("model") else None,
            "last_t": sess["last_t"], "last_ts": iso(sess["last_t"]),
            "pid": proc["pid"] if proc else None,
            "session_id": sess["session_id"], "source_file": home_short(f["path"]),
            "truncated": sess.get("truncated", False),
            "events": public_events(evs, 15),
        })

    # Git projects without sessions join in if there are rooms left
    for r in gitinfo.scan(cfg.get("project_dirs") or []):
        if ignored(cfg, r["path"]):
            continue
        proj = ensure_project(r["path"])
        proj["last_activity"] = max(proj["last_activity"] or 0, r["t"])

    # Cloud agents: in the room of the project with the same name, otherwise the cloud project gets its own room.
    cloud = external.cloud_agents(ext, now, waiting_s)
    by_name = {}
    for p in sorted(projects.values(), key=lambda p: p["last_activity"] or 0):
        by_name[p["name"].lower()] = p
    by_name.update({folder_name(p["_path"]).lower(): p for p in sorted(projects.values(), key=lambda p: p["last_activity"] or 0)})
    for a in cloud:
        name = a["project_name"] or t_("Cloud work")
        proj = by_name.get(name.lower())
        if proj is None:
            proj = by_name[name.lower()] = ensure_project("cloud:" + name.lower())
            proj.update(name=project_name(proj["_path"], name), path=t_("in the cloud"), cloud_only=True)
        a.update(project=proj["id"], reported=name, project_name=proj["name"], name=f"{a['name']} · {proj['name']}")
        proj["last_activity"] = max(proj["last_activity"] or 0, a["last_t"])
        proj["cloud"] = proj.get("cloud", 0) + (a["status"] == "active")
    agents += cloud

    priv["projects"] = {p["id"]: path for path, p in projects.items() if not path.startswith("cloud:")}
    by_id = {p["id"]: p for p in projects.values()}
    for a in agents:
        p = by_id.get(a["project"])
        if p:
            p["agents"] += 1
            if a["status"] != "idle":
                p["active" if a["status"] == "active" else "waiting"] += 1
                keep[p["id"]] = now
    for pid in [k for k, t in keep.items() if k != ROOMS and now - t > float(cfg.get("room_keep_seconds", 600))]:
        del keep[pid]

    for path, p in projects.items():
        p["studio"] = bool(studio(path))

    # Rooms: every project that is busy or just was, however many there are; the building grows along. Quiet projects fill up
    # the first four offices, and the music project used last always keeps a studio.
    def busy(p):
        return p["active"] + p["waiting"] > 0
    # A project that has a room and is still busy keeps it, even when the office fills up.
    held = keep.get(ROOMS, ())
    ranked = sorted(projects.values(), key=lambda p: (p["active"] > 0, busy(p), p["id"] in keep, p["id"] in held,
                                                      p["agents"] > 0, p["last_activity"] or 0), reverse=True)
    limit = max(8, int(cfg.get("max_projects", 40)))
    needed = [p for p in ranked if busy(p) or p["id"] in keep][:limit]
    rooms = list(needed)
    for kind, least in ((False, 4), (True, 1)):
        have = sum(1 for p in needed if p["studio"] == kind)
        rooms += [p for p in ranked if p["studio"] == kind and p not in needed][:max(0, min(least - have, limit - len(rooms)))]
    room_ids = {p["id"] for p in rooms}
    keep[ROOMS] = room_ids
    infos = gitinfo.repo_infos(p["_path"] for p in rooms if not p["_path"].startswith("cloud:"))
    for p in rooms:
        r = infos.get(p["_path"])
        if r:
            p.update(branch=r["branch"], dirty=r["dirty"], last_commit=r["last_commit"])

    order = {"waiting": 0, "active": 1, "idle": 2}
    agents.sort(key=lambda a: (order[a["status"]], a["sub"], -(a["last_t"] or 0)))
    working = {(a["project"], a["kind"]) for a in agents if a["status"] != "idle"}
    per_room: dict[str, int] = {}
    on_break: set = set()
    shown, offstage, hidden = [], [], 0
    for a in agents:
        if a["status"] == "idle":
            # On a break: one figure per project and kind, and only if it is not at work elsewhere.
            key = (a["project"], a["kind"])
            if key in working or key in on_break or len(on_break) >= int(cfg.get("max_on_break", 14)):
                hidden += 1
                continue
            on_break.add(key)
        else:
            n = per_room.get(a["project"], 0)
            if a["project"] not in room_ids or n >= int(cfg.get("max_agents_per_room", 4)):
                offstage.append(a)
                if a["project"] in by_id:
                    by_id[a["project"]]["overflow"] += 1
                continue
            per_room[a["project"]] = n + 1
        shown.append(a)

    # last real session per project, not a changed file in the folder
    board_rank: dict = {}
    for a in agents:
        board_rank[a["project"]] = max(board_rank.get(a["project"], 0), a["last_t"] or 0)
    # Project board: everything that had a session in this time window, even without a room
    board = []
    for p in sorted((p for p in projects.values() if p["agents"]),
                    key=lambda p: (p["active"] > 0, busy(p), board_rank.get(p["id"], 0)), reverse=True)[:40]:
        mine = [a for a in agents if a["project"] == p["id"]]
        board.append({"id": p["id"], "name": p["name"], "active": p["active"], "waiting": p["waiting"],
                      "last_activity": board_rank.get(p["id"]) or p["last_activity"], "room": p["id"] in room_ids,
                      "doing": [{k: a[k] for k in ("id", "kind", "place", "sub", "status", "activity", "tool", "target", "open_since", "last_t")}
                                for a in mine if a["status"] != "idle"][:6]})
    for p in projects.values():
        p.pop("_path")

    # Bots
    bot_agents = []
    for b in bots_mod.load_bots(cfg.get("bots_dirs"), cfg.get("bots_file")):
        is_director = "grok" in b["name"].lower()
        role = "director" if is_director else "specialist"
        recent = b["last_t"] is not None and now - b["last_t"] < max(active_s, 120)
        bot_agents.append({
            "id": "bot-" + b["id"], "kind": "bot", "role": role, "role_name": ROLE_NAME[role],
            "name": b["name"], "title": b["title"] or ROLE_NAME[role], "project": None,
            "status": "active" if recent else "idle", "activity": "running" if recent else "idle",
            "tool": "", "target": (t_("{file} updated", file=b["evidence_file"]) if recent and b["evidence_file"] else ""),
            "tool_t": b["last_t"], "test_result": None, "branch": None, "last_t": b["last_t"], "last_ts": iso(b["last_t"]),
            "pid": None, "session_id": None, "source_file": home_short(b["folder"]) if b["folder"] else "bots.json",
            "evidence": (t_("Last changed file: {file}", file=b["evidence_file"]) if b["evidence_file"] else t_("No activity files")),
            "events": [],
        })
    bot_agents += external.relay_bots(ext, now)
    bot_agents.sort(key=lambda a: (a["role"] != "director", a["name"].lower()))

    busy_all = [a for a in agents if a["status"] != "idle"] + bot_agents
    counts = {
        "active": sum(1 for a in busy_all if a["status"] == "active"),
        "waiting": sum(1 for a in busy_all if a["status"] == "waiting"),
        "idle": sum(1 for a in shown + bot_agents if a["status"] == "idle"),
        "projects": len(rooms), "projects_without_room": sum(1 for p in projects.values() if busy(p) and p["id"] not in room_ids),
        "projects_active": sum(1 for p in projects.values() if p["active"]),
        "bots": len(bot_agents), "hidden": hidden, "hidden_busy": len(offstage),
        "processes": len(live), "cloud_active": sum(1 for a in cloud if a["status"] == "active"),
    }
    source_info["cloud"] = {"configured": bool(ext.get("relay_configured")), "ok": ext.get("relay") is not None,
                            "codex_ok": ext.get("codex") is not None, "agents": len(cloud)}
    source_info["claude"]["self_report"] = ext.get("claude") is not None
    return {
        "mode": "live", "now": now, "generated_at": iso(now),
        "counts": counts, "rooms": rooms, "agents": shown,
        # at work but without a chair (room full): in the list, not in the building
        "offstage": [{k: a[k] for k in ("id", "kind", "place", "sub", "status", "activity", "target", "project", "project_name", "open_since", "last_t")} for a in offstage],
        "bots": bot_agents, "board": board,
        "processes": [{"pid": p["pid"], "kind": p["kind"], "cwd": project_name(p["cwd"]) if p["cwd"] else None} for p in live],
        "sources": source_info,
    }
