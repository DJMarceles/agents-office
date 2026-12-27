"""Scoreboard: what was done in the last 24 hours, 7 and 30 days, per project and per category.

Sources: timestamps in the logs of Claude Code and Codex, git commits on this computer and reported cloud agents.
Working time is counted in blocks of 5 minutes per agent. A block counts if something happened in the log, or if a
tool that had started was still running (at most 30 minutes without news, so a forgotten window does not count).
Your own time has three parts, and minutes in which you were busy in several sessions at once count once:
  1. steering: every block of 10 minutes in which you typed something yourself (METR's method);
  2. reviewing in the chat: from the agent's last answer to your next message, if that came within 15 minutes;
  3. reviewing outside the chat: cannot be measured; 0 by default, you can add a fixed number of minutes per working day.
"Doing it yourself" is an estimate: agent hours times a factor you choose. See docs/method.md.
The counts live in a small file of their own; nothing of the contents of the logs is kept.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
from datetime import timedelta

from . import gitinfo, patience
from .cloudhours import CloudBook
from .config import helper_name, ignored
from .costs import CostDesk
from .events import parse_ts
from .hours import HourBook, log_id, midnight
from .i18n import t as t_
from .names import word_in
from .usage import UsageBook

SLOT = 300
KEEP_DAYS = 31
MINE = 600                                             # block for your own time (seconds)
REVIEW_GAP = 900                                       # if your reply takes longer, you were probably doing something else
REVIEWS, REVIEW = (0, 30, 60, 120), 0                  # minutes of review outside the chat per working day; 0 = only what was measured
FULLTIME = {"d1": 8, "d7": 40, "d30": 40 * 30 / 7}     # hours one full-timer works in that period
# How many hours of manual work one agent hour replaces. This is an assumption, not a measurement. 3 = our own calculation from
# METR data on seven people (time gain divided by average number of parallel agents, 2.0 to 4.2). 8 = Carnegie Mellon/Stanford trial
# (agents 88.3% less time, successful tasks only). 5 lies between both. 2 is the cautious default.
FACTORS, FACTOR = (2, 3, 5, 8), 2
OTHER = "Other"                                       # category for everything that matches nothing
MAX_TOOL_GAP = 1800
WINDOWS = {"d1": 86400, "d7": 7 * 86400, "d30": 30 * 86400}
_TS = re.compile(rb'"timestamp"\s*:\s*"([^"\\]{10,40})"')
_CWD = re.compile(rb'"cwd"\s*:\s*("(?:[^"\\]|\\.)*")')
_OPEN = re.compile(rb'"type"\s*:\s*"(?:tool_use|function_call|custom_tool_call|local_shell_call)"')
_ANSWER = re.compile(rb'"type"\s*:\s*"(?:assistant|agent_message|task_complete)"|"role"\s*:\s*"assistant"')
_CHUNK = 4 << 20
VERSION = 5                                            # raise when counting changes; old counts are then read again
_SDK = re.compile(rb'"entrypoint"\s*:\s*"sdk')


# for the hour book: the turn is finished (waiting for you), work starts again, or the agent itself waits for something else
_ENDED = re.compile(rb'"type"\s*:\s*"(?:task_complete|turn_complete|turn_aborted)"|"stop_reason"\s*:\s*"end_turn"')
_RESUME = re.compile(rb'"type"\s*:\s*"(?:task_started|turn_started|user_message|user|assistant)"')
_PARKED = re.compile(rb'"name"\s*:\s*"(?:Task|Agent|wait|wait_agent|AskUserQuestion|ExitPlanMode)"')
_NOT_TYPED = ("<command-", "<local-command", "<task-notification", "<system-reminder", "<bash-", "Caveat:", "[Request interrupted")


def typed_by_human(ln: bytes) -> bool:
    """True if this log line is a message you typed yourself (no tool result, subagent or system text)."""
    if b'"tool_result"' in ln or not (b'"user_message"' in ln or b'"UserMessage"' in ln or b"user" in ln and b'"role"' in ln):
        return False
    try:
        o = json.loads(ln)
        if o.get("type") == "event_msg":
            p = o.get("payload") or {}
            # newer Codex versions store messages as completed items of a turn
            return p.get("type") == "user_message" or p.get("type") == "item_completed" and (p.get("item") or {}).get("type") == "UserMessage"
        if o.get("type") != "user" or o.get("isMeta") or o.get("isSidechain") or o.get("isCompactSummary"):
            return False
        c = (o.get("message") or {}).get("content")
        if isinstance(c, list):
            c = next((b.get("text") for b in c if isinstance(b, dict) and b.get("type") == "text"), "")
        return isinstance(c, str) and bool(c.strip()) and not c.lstrip().startswith(_NOT_TYPED)
    except (ValueError, AttributeError, RecursionError):
        return False


def started_by_machine(ln: bytes) -> bool:
    """True if a script, schedule or other agent started this session: you did not type the prompt in it."""
    if _SDK.search(ln):
        return True
    if b'"session_meta"' not in ln:
        return False
    try:
        o = json.loads(ln)
        p = o.get("payload") or {}
        return o.get("type") == "session_meta" and (isinstance(p.get("source"), dict) or p.get("source") in ("exec", "mcp") or p.get("thread_source") not in (None, "user"))
    except (ValueError, AttributeError, RecursionError):
        return False


def scan_log(path: str, rec: dict) -> dict:
    """Processes only the lines added since last time."""
    size = os.path.getsize(path)
    if size < rec.get("off", 0):
        rec = {}
    slots, last, waiting = set(rec.get("slots", ())), rec.get("last", 0.0), rec.get("open", False)
    off, cwd, mine = rec.get("off", 0), rec.get("cwd"), set(rec.get("mine", ()))
    review, done = set(rec.get("review", ())), rec.get("done", 0.0)   # done: when the agent finished and it became your move
    auto = rec.get("auto", False)
    iv, ended, parked = [list(x) for x in rec.get("iv", ())], rec.get("ended", False), rec.get("parked", False)
    all_mine, all_review = set(rec.get("all_mine", ())), set(rec.get("all_review", ()))
    with open(path, "rb") as fh:
        fh.seek(off)
        while True:
            lines = fh.readlines(_CHUNK)
            if not lines:
                break
            for ln in lines:
                if not ln.endswith(b"\n"):
                    break  # half a line: next time
                off += len(ln)
                m = _TS.search(ln)
                t = parse_ts(m.group(1).decode()) if m else None
                if cwd is None:
                    c = _CWD.search(ln)
                    if c:
                        try:
                            cwd = json.loads(c.group(1))
                        except ValueError:
                            pass
                auto = auto or started_by_machine(ln)
                if t is None:
                    continue
                if last and 0 < t - last <= (MAX_TOOL_GAP if waiting else SLOT):
                    slots.update(range(int(last // SLOT), int(t // SLOT) + 1))
                slots.add(int(t // SLOT))
                typed, ms = typed_by_human(ln), round(t * 1000)
                if not iv or iv[-1][1] < ms:
                    worked = 0 < t - last <= (MAX_TOOL_GAP if waiting else SLOT) and not (ended or parked or typed and done)
                    if iv and worked:
                        iv[-1][1] = ms
                    elif iv and iv[-1][0] == iv[-1][1]:
                        iv[-1] = [ms, ms]              # single line without a follow-up: no measurable time
                    else:
                        iv.append([ms, ms])
                ended = bool(_ENDED.search(ln)) or ended and not _RESUME.search(ln)
                parked = bool(_OPEN.search(ln)) and bool(_PARKED.search(ln))
                if typed:
                    mine.add(int(t // MINE))
                    all_mine.add(int(t // MINE))
                    if done and 0 < t - done <= REVIEW_GAP:
                        review.update(range(int(done // 60), int(t // 60) + 1))
                        all_review.update(range(int(done // 60), int(t // 60) + 1))
                    done = 0.0
                last, waiting = max(last, t), bool(_OPEN.search(ln))
                if waiting:
                    done = 0.0
                elif _ANSWER.search(ln):
                    done = t
            else:
                continue
            break                                      # half a line: stop here, the rest may be written while we read
    return {"off": off, "cwd": cwd, "last": last, "open": waiting, "slots": sorted(slots), "mine": sorted(mine),
            "review": sorted(review), "done": done, "auto": auto, "v": VERSION,
            "iv": iv, "ended": ended, "parked": parked, "all_mine": sorted(all_mine), "all_review": sorted(all_review)}


def commits(repo: str, since_days: int = KEEP_DAYS) -> list[tuple[str, float]]:
    """(hash, time) of your own commits; commits by others in a cloned repo do not count."""
    def git(*args):
        return gitinfo.run_git(repo, *args, timeout=15) or ""
    me = git("config", "user.email").strip().lower()
    out = []
    for ln in git("log", "--all", f"--since={since_days} days ago", "--format=%H%x1f%ct%x1f%ae%x1f%ce").splitlines():
        h, ct, ae, ce = (ln.split("\x1f") + ["", "", ""])[:4]
        if not me or me in (ae.lower(), ce.lower()) or ae.lower() == "noreply@anthropic.com":
            out.append((h, float(ct)))
    return out


def load_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            d = json.load(fh)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save_json(path: str, data: dict):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


class Stats:
    def __init__(self, cfg, discover, project_key, project_name, project_id, folder_name=None, names=None):
        self.cfg, self.discover = cfg, discover
        self.project_key, self.project_name, self.project_id = project_key, project_name, project_id
        self.folder_name, self.own = folder_name or project_name, names      # we match on the folder and show your own name
        self.path, self.parts_path = cfg.get("stats_file") or "", cfg.get("categories_file") or ""
        saved = load_json(self.path) if self.path else {}
        self.files, self.cloud = saved.get("files", {}), saved.get("cloud", {})
        self.commits: dict = saved.get("commits", {})   # project key -> {hash: time}
        self.chosen = load_json(self.parts_path) if self.parts_path else {}
        self.lock = threading.Lock()
        self.book = HourBook(cfg.get("hours_dir") or "", load_json, save_json)
        self.usage = UsageBook(cfg.get("hours_dir") or "")
        self.costs = CostDesk(cfg.get("hours_dir") or "", self.book, self.usage, project_id, project_name, load_json, save_json, cfg.get("currency") or "EUR", helper=lambda k: helper_name(cfg, k))
        self.clouds = CloudBook(cfg.get("hours_dir") or "", cfg, project_id, load_json, save_json)
        self.ready, self.result = False, None
        self._said: set = set()

    # ---- categories (clients, internal, ...)
    def parts(self) -> list[str]:
        return [*(self.cfg.get("categories") or {}), OTHER]

    def part_of(self, key: str) -> str:
        pid = self.project_id(key)
        if self.chosen.get(pid) in self.parts():
            return self.chosen[pid]
        for name in dict.fromkeys((self.folder_name(key), self.project_name(key))):
            for part, words in (self.cfg.get("categories") or {}).items():
                if any(word_in(str(w), name) for w in words):
                    return part
        return OTHER

    def choose(self, pid: str, part: str) -> bool:
        if part not in self.parts() or not re.fullmatch(r"p-[0-9a-f]{10}", pid or ""):
            return False
        with self.lock:
            self.chosen[pid] = part
            if self.parts_path:
                save_json(self.parts_path, self.chosen)
        self.summarize()
        return True

    # ---- comparison with doing it yourself
    def factor(self) -> int:
        f = self.chosen.get("_factor")
        return f if f in FACTORS else FACTOR

    def review(self) -> int:
        m = self.chosen.get("_review")
        return m if m in REVIEWS else REVIEW

    def set_option(self, name: str, value) -> bool:
        """name: "factor" (hours of manual work per agent hour) or "review" (minutes of review outside the chat per working day)."""
        if type(value) is not int or value not in {"factor": FACTORS, "review": REVIEWS}.get(name, ()):
            return False
        with self.lock:
            self.chosen["_" + name] = value
            if self.parts_path:
                save_json(self.parts_path, self.chosen)
        self.summarize()
        return True

    # ---- collecting
    def note_cloud(self, agents, now: float):
        """Cloud work leaves no log on this computer; we count what we see while the office is running."""
        with self.lock:
            for a in agents:
                name = a.get("reported") or a.get("project_name")
                if a["status"] == "active" and name:
                    slots = self.cloud.setdefault("cloud:" + name.lower(), {"name": name, "slots": []})["slots"]
                    s = f"{int(now // SLOT)}|{a['id'][-24:]}"
                    if s not in slots[-60:]:
                        slots.append(s)

    def collect(self, now: float | None = None):
        now = now or time.time()
        oldest = now - KEEP_DAYS * 86400
        files = self.discover(self.cfg)
        known = {log_id(f["path"]) for f in files}
        files += [f for f in self.archived() if log_id(f["path"]) not in known]
        held = False
        for f in files:
            rec = self.files.get(f["path"])
            if rec is None and f.get("archived"):
                # the log moved to the archive: the count moves along, otherwise it counts twice
                was = next((p for p in self.files if os.path.basename(p) == os.path.basename(f["path"])), None)
                if was:
                    with self.lock:
                        rec = self.files[f["path"]] = self.files.pop(was)
            if rec and rec.get("v") != VERSION:
                rec = None  # count by an older version: read again
            if rec and rec["off"] == f["size"]:
                if rec.get("iv") and (self.book.refill or log_id(f["path"]) not in self.book.logs) and not ignored(self.cfg, rec.get("cwd")):
                    self.book.note(f["path"], f["source"], f["sub"], rec)   # the hours folder was gone: fill it again
                self.count_usage(f, rec)
                continue
            try:
                new = scan_log(f["path"], rec or {})
                new["key"] = self.project_key(new["cwd"])
            except gitinfo.NotYet:      # never book under a guess: look at this log again next round
                self.usage.missed = held = True
                continue
            except OSError:
                self.usage.missed = True
                continue
            except Exception as exc:  # noqa: BLE001 - one strange log may not stop the count of all others
                self.usage.missed = True
                self._say(f["path"], f"One log is not counted: {type(exc).__name__}")
                continue
            if not ignored(self.cfg, new["cwd"]):
                self.book.note(f["path"], f["source"], f["sub"], new)
            with self.lock:
                self.files[f["path"]] = new
            self.count_usage(f, new)
        self._try(self.usage.done, now)
        if not held:
            self.book.first_run_done(now)
        self._try(self.clouds.fetch)
        self.book.refill = False
        self.book.save()
        self._try(self.costs.diary, now)
        low = int(oldest // SLOT)
        found = gitinfo.scan(self.cfg.get("project_dirs") or [])      # can take seconds while macOS asks for permission: never inside the lock
        with self.lock:
            for p, rec in list(self.files.items()):
                rec["slots"] = [s for s in rec["slots"] if s >= low]
                rec["mine"] = [s for s in rec.get("mine", ()) if s * MINE >= oldest]
                rec["review"] = [m for m in rec.get("review", ()) if m * 60 >= oldest]
                if not rec["slots"] and not os.path.exists(p):
                    del self.files[p]
            for k, c in list(self.cloud.items()):
                c["slots"] = [s for s in c["slots"] if int(s.split("|")[0]) >= low]
                if not c["slots"]:
                    del self.cloud[k]
            repos = {r["path"] for r in found} | {r["key"] for r in self.files.values() if r.get("key")}
        for repo in sorted(repos):
            if not ignored(self.cfg, repo) and gitinfo.is_repo(repo):
                new = {**{h: t for h, t in self.commits.get(repo, {}).items() if t >= oldest}, **dict(patience.ask("commits", repo, commits, (), wait=40))}
                with self.lock:                                       # the page may be adding up right now
                    self.commits[repo] = new
        self.summarize(now)
        self.ready = True
        if self.path:
            with self.lock:
                save_json(self.path, {"files": self.files, "cloud": self.cloud, "commits": self.commits})

    def _say(self, about: str, text: str):
        """Once per problem, not every minute again. Never a path or text from a log."""
        if about not in self._said:
            self._said.add(about)
            print(text, flush=True)

    @staticmethod
    def _try(step, *args):
        """A problem with the usage may never stop the hours and the scoreboard."""
        try:
            step(*args)
        except Exception as exc:  # whatever it is: the scoreboard goes on
            print(f"Usage not updated: {type(exc).__name__}", flush=True)

    def count_usage(self, f: dict, rec: dict):
        self._try(self.usage.read, f, rec.get("key"))   # also of helper programs: those cost money too

    def archived(self) -> list[dict]:
        """Archived Codex sessions: no longer in view, but the hours were worked."""
        top = self.cfg.get("codex_sessions_dir") or ""
        out = []
        for root, _, names in os.walk(os.path.join(os.path.dirname(top.rstrip("/")), "archived_sessions") if top else ""):
            for n in names:
                if n.endswith(".jsonl"):
                    try:
                        st = os.stat(os.path.join(root, n))
                    except OSError:
                        continue
                    out.append({"source": "codex", "path": os.path.join(root, n), "sub": False, "mtime": st.st_mtime, "size": st.st_size, "archived": True})
        return out

    def hours(self, first, last, picked) -> dict:
        """Hours overview for a client; reported cloud work stands apart and never ends up in the measured hours."""
        out = self.book.report(first, last, picked, self.project_id, self.project_name)
        lo, hi = midnight(first), midnight(last + timedelta(1))
        with self.lock:
            seen = {c["name"].lower(): sum(SLOT // 60 for s in c["slots"] if lo <= int(s.split("|")[0]) * SLOT < hi) for c in self.cloud.values()}
        with self.book.lock:
            spent: dict = {}
            for e in self.book.logs.values():
                spent[e["k"]] = spent.get(e["k"], 0) + sum(b - a for a, b in e["iv"])
        keys = sorted(k for k, ms in spent.items() if ms >= 60000)      # only projects with real hours
        names, folders = ({self.project_id(k): f(k) for k in keys} for f in (self.project_name, self.folder_name))
        # cloud work reports the name of the folder; only if that does not match, the name you gave counts. With two equal names: the one with most hours
        known: dict = {}
        for called in (names, folders):
            known.update({n.lower(): i for i, n in called.items()})
            known.update({called[p["id"]].lower(): p["id"] for p in reversed(out["projects"]) if p["id"] in called})
        groups = self.clouds.report(lo, hi, known)
        mine = dict(self.own.names) if self.own else {}
        have = {p["id"] for p in out["projects"]}
        for g in groups:
            if g["project"] and g["project"] not in have:     # only cloud work here: can be ticked, with zero measured hours
                have.add(g["project"])
                out["projects"].append({"id": g["project"], "name": names.get(g["project"]) or mine.get(g["project"]) or g["name"], "path": t_("only in the cloud in this period"),
                                        "minutes": 0, "own": 0, "sessions": 0})
        shown = {**mine, **names}
        for g in groups:
            if g["project"] and not g["chosen"]:
                g["name"] = shown.get(g["project"], g["name"])
        for p in out["projects"]:
            p["cloud"] = sum(g["minutes"] for g in groups if g["project"] == p["id"])
            p["seen"] = seen.get(folders.get(p["id"], p["name"]).lower(), 0) if self.clouds.since is None else 0
        since = self.clouds.since
        out["cloud"] = {"state": self.clouds.state, "since": time.strftime("%Y-%m-%d", time.localtime(since / 1000)) if since else None, "groups": groups,
                        "targets": sorted(({"id": i, "name": n} for i, n in names.items()), key=lambda x: x["name"].lower())}
        out["ready"] = self.ready
        return out

    def summarize(self, now: float | None = None):
        now = now or time.time()
        rows: dict = {}
        typed: set = set()     # minutes in which you steered
        checked: set = set()   # minutes in which you reviewed an answer
        busy: set = set()      # blocks in which an agent worked on this computer
        local = dict.fromkeys(WINDOWS, 0.0)

        def row(key, name=None):
            if key not in rows:
                own = self.own.own(key) if self.own else ""
                rows[key] = {"id": self.project_id(key), "name": own or name or self.project_name(key), "folder": name or self.folder_name(key),
                             "own": bool(own), "space": self.own.space(key) if self.own else "", "part": self.part_of(key) if name is None else self._cloud_part(name),
                             **{w: {"hours": 0.0, "sessions": 0, "commits": 0} for w in WINDOWS}}
            return rows[key]
        days = {time.strftime("%Y-%m-%d", time.localtime(now - i * 86400)): {"hours": 0.0, "commits": 0} for i in range(30)}
        day_of: dict = {}

        def add(r, slots, session=True):
            for w, span in WINDOWS.items():
                n = sum(1 for s in slots if (s + 1) * SLOT > now - span)
                r[w]["hours"] += n * SLOT / 3600
                r[w]["sessions"] += bool(n) and session
            for s in slots:
                h = s // 12
                d = day_of.get(h) or day_of.setdefault(h, time.strftime("%Y-%m-%d", time.localtime(h * 3600)))
                if d in days:
                    days[d]["hours"] += SLOT / 3600
        with self.lock:
            names, called = {}, {}
            for path, rec in self.files.items():
                if ignored(self.cfg, rec.get("cwd")):
                    continue
                if "/subagents/" not in path and not rec.get("auto"):
                    typed.update(m for b in rec.get("mine", ()) for m in range(b * MINE // 60, (b + 1) * MINE // 60))
                    checked.update(rec.get("review", ()))
                if rec.get("key"):
                    add(row(rec["key"]), rec["slots"], session="/subagents/" not in path)
                    busy.update(rec["slots"])
                    for w, span in WINDOWS.items():
                        local[w] += sum(1 for s in rec["slots"] if (s + 1) * SLOT > now - span) * SLOT / 3600
                    names[self.folder_name(rec["key"]).lower()] = rec["key"]
                    called[self.project_name(rec["key"]).lower()] = rec["key"]
            for key in self.commits:
                names.setdefault(self.folder_name(key).lower(), key)
            names = {**called, **names}
            for key, c in self.cloud.items():
                here = names.get(c["name"].lower())
                by_agent: dict = {}
                for s in c["slots"]:
                    t, _, who = s.partition("|")
                    by_agent.setdefault(who, []).append(int(t))
                for slots in by_agent.values():
                    add(row(here) if here else row(key, c["name"]), slots)
            seen = set()
            for key, cs in self.commits.items():
                if ignored(self.cfg, key):
                    continue
                for h, t in cs.items():
                    if h in seen:
                        continue  # the same commit in a second copy of the repo
                    seen.add(h)
                    if now - t <= WINDOWS["d30"]:
                        r = row(key)
                        for w, span in WINDOWS.items():
                            r[w]["commits"] += now - t <= span
                        d = time.strftime("%Y-%m-%d", time.localtime(t))
                        if d in days:
                            days[d]["commits"] += 1
        rows = {k: r for k, r in rows.items() if r["d30"]["hours"] or r["d30"]["commits"]}

        def total(rs):
            return {w: {"hours": round(sum(r[w]["hours"] for r in rs), 1), "sessions": sum(r[w]["sessions"] for r in rs),
                        "commits": sum(r[w]["commits"] for r in rs),
                        "projects": sum(1 for r in rs if r[w]["hours"] or r[w]["commits"])} for w in WINDOWS}
        rs = sorted(rows.values(), key=lambda r: (-r["d30"]["hours"], -r["d30"]["commits"]))
        tot, f = total(rs), self.factor()
        compare = {}
        for w, span in WINDOWS.items():
            # only work on this computer: your own time on cloud sessions is unknown, including them would flatter the result
            since = (now - span) / 60
            steer, check = {m for m in typed if m + 1 > since and m * 60 <= now}, {m for m in checked if m + 1 > since} - typed
            workdays = min(span // 86400, len({time.strftime("%Y-%m-%d", time.localtime(h * 3600)) for h in {m // 60 for m in steer}}))
            outside = workdays * self.review() / 60
            mine = (len(steer) + len(check)) / 60 + outside
            running = {s * SLOT // 60 + i for s in busy if (s + 1) * SLOT > now - span for i in range(SLOT // 60)}
            elapsed = len(running | steer | check) / 60 + outside
            by_hand = local[w] * f
            compare[w] = {"by_hand": round(by_hand, 1), "mine": round(mine, 1), "people": round(by_hand / FULLTIME[w], 1),
                          "steer": round(len(steer) / 60, 1), "check": round(len(check) / 60, 1), "outside": round(outside, 1),
                          "times": round(by_hand / mine, 1) if mine else None,
                          "faster": round(by_hand / elapsed, 1) if mine else None,
                          "saved": round((1 - mine / by_hand) * 100) if mine and by_hand else None}
        out = {"t": now, "compare": compare, "factor": f, "factors": FACTORS, "review": self.review(), "reviews": REVIEWS, "total": tot, "part_names": self.parts(),
               "parts": [{"name": p, **total([r for r in rs if r["part"] == p])} for p in self.parts()],
               "days": [{"day": d, "hours": round(v["hours"], 1), "commits": v["commits"]} for d, v in sorted(days.items())],
               "projects": [{**r, **{w: {**r[w], "hours": round(r[w]["hours"], 1)} for w in WINDOWS}} for r in rs]}
        self.result = out
        return out

    def _cloud_part(self, name: str) -> str:
        return self.part_of("cloud:" + name.lower())

    def run(self, every: float = 60):
        def loop():
            while True:
                try:
                    self.collect()
                except Exception as exc:  # noqa: BLE001 - the scoreboard must never bring down the office
                    self._say(type(exc).__name__, f"Scoreboard not updated: {type(exc).__name__}")
                time.sleep(every)
        threading.Thread(target=loop, daemon=True).start()

