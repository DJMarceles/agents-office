"""Sample data: an invented studio with invented projects, so you can look around before you connect anything of your own.

Everything lives in a temporary folder that is removed on exit. The home folder is pointed there as well, so this
mode cannot read your own logs, projects or settings, not even by accident.
"""
from __future__ import annotations

import atexit
import hashlib
import json
import os
import random
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone

from . import external, procs
from .config import DEFAULTS, _expand

#          folder               category     claude, codex sessions per week, files
PROJECTS = [("bakery-webshop", "Clients", 6, 3, ["src/cart.ts", "src/checkout/payment.ts", "src/catalog/bread.ts", "tests/cart.test.ts"]),
            ("harbour-booking", "Clients", 5, 3, ["app/berths.py", "app/calendar.py", "app/api/reserve.py", "tests/test_reserve.py"]),
            ("museum-audio-guide", "Clients", 4, 1, ["src/player.tsx", "src/tour/route.tsx", "content/rooms.json", "src/map.tsx"]),
            ("invoice-robot", "Products", 4, 3, ["robot/match.py", "robot/export.py", "robot/rules.yaml", "tests/test_match.py"]),
            ("garden-planner", "Products", 3, 2, ["src/beds.rs", "src/season.rs", "src/ui/grid.rs", "tests/season.rs"]),
            ("fleet-dashboard", "Clients", 2, 2, ["web/map.vue", "web/trips.vue", "api/trips.go", "api/trips_test.go"]),
            ("studio-website", "Internal", 1, 1, ["pages/index.astro", "pages/work.astro", "styles/site.css"]),
            ("newsletter-engine", "Internal", 1, 0, ["send/queue.ts", "send/template.ts", "tests/queue.test.ts"]),
            ("podcast-mixer", "Products", 3, 3, ["mixer/levels.py", "mixer/intro.py", "mixer/export.py", "tests/test_levels.py"])]
# who is in the office when you open it: project, kind, state
STAFF = [(0, "claude", "busy"), (0, "codex", "busy"), (1, "claude", "busy"), (1, "claude", "waiting"), (2, "claude", "busy"),
         (3, "codex", "busy"), (3, "claude", "busy"), (4, "codex", "waiting"), (5, "claude", "break"), (6, "codex", "break"), (7, "claude", "break"),
         (8, "codex", "busy")]
# projects nobody touched for a while: folder, category, kind, days silent, stopped in the middle of the work, changed files left, files
QUIET = [("recipe-cards", "Products", "claude", 1.4, False, 0, ["cards/print.ts", "cards/units.ts"]),
         ("ferry-timetable", "Clients", "codex", 2.2, True, 2, ["times/parse.py", "times/season.py", "tests/test_times.py"]),
         ("intake-form", "Clients", "claude", 3.3, False, 3, ["form/steps.tsx", "form/check.ts", "form/send.ts"]),
         ("choir-planner", "Internal", "claude", 5.6, False, 0, ["plan/rehearsals.rb", "plan/seats.rb"]),
         ("bike-rental-map", "Clients", "claude", 9, True, 1, ["map/stations.vue", "map/route.vue"]),
         ("wine-cellar", "Products", "codex", 13, False, 0, ["cellar/stock.go", "cellar/labels.go"]),
         ("photo-sorter", "Products", "claude", 19, False, 0, ["sort/dates.py", "sort/places.py"]),
         ("old-newsletter", "Internal", "codex", 27, False, 0, ["send/list.ts"])]
SUBJECTS = ["Add empty state", "Fix rounding in totals", "Split the form into steps", "Cover the edge cases with tests", "Speed up the first load",
            "Clean up unused code", "Show a clear error message", "Update the copy", "Add keyboard navigation", "Handle time zones"]


def _iso(t: float) -> str:
    return datetime.fromtimestamp(t, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class _Log:
    """One invented session, written in the format of Claude Code or Codex."""

    def __init__(self, home: str, project, kind: str, t: float, rnd: random.Random):
        self.kind, self.files, self.rnd, self.n = kind, project[4], rnd, 0
        self.cwd = os.path.join(home, "Projects", project[0])
        self.sid = str(uuid.UUID(int=rnd.getrandbits(128), version=4))
        self.model = rnd.choices(["claude-opus-5-5", "claude-haiku-5-5"], [4, 1])[0] if kind == "claude" else "gpt-6.2-sol"
        self.context = rnd.randint(18000, 40000)
        if kind == "claude":
            self.path = os.path.join(home, ".claude", "projects", self.cwd.replace("/", "-"), self.sid + ".jsonl")
        else:
            d = datetime.fromtimestamp(t)
            self.path = os.path.join(home, ".codex", "sessions", d.strftime("%Y/%m/%d"), f"rollout-{d:%Y-%m-%dT%H-%M-%S}-{self.sid}.jsonl")
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        self.lines: list[str] = []
        self.last, self.call, self.answers = t, None, 0
        if kind == "codex":
            self._add(t, {"type": "session_meta", "payload": {"id": self.sid, "cwd": self.cwd, "source": "cli", "git": {"branch": "main"}}})

    def _add(self, t: float, rec: dict):
        base = {"cwd": self.cwd, "gitBranch": "main", "sessionId": self.sid} if self.kind == "claude" else {}
        self.lines.append(json.dumps({"timestamp": _iso(t), **base, **rec}) + "\n")
        self.last = t

    def _tokens(self) -> tuple:
        """Invented usage: the context grows with every step and starts again when it is full."""
        new, out = self.rnd.randint(400, 6000), self.rnd.randint(80, 1500)
        cached, self.context = self.context, self.context + new + out if self.context < 150000 else self.rnd.randint(18000, 40000)
        return new, out, cached

    def _claude(self, t: float, stop: str, block: dict):
        new, out, cached = self._tokens()
        self.answers += 1
        self._add(t, {"type": "assistant", "requestId": f"req_{self.answers}", "message": {
            "id": f"msg_{self.sid[:8]}_{self.answers}", "role": "assistant", "model": self.model, "stop_reason": stop, "content": [block],
            "usage": {"input_tokens": 3, "output_tokens": out, "cache_read_input_tokens": cached, "cache_creation_input_tokens": new}}})

    def _codex_tokens(self, t: float):
        new, out, cached = self._tokens()
        self._add(t, {"type": "event_msg", "payload": {"type": "token_count", "info": {"last_token_usage": {"input_tokens": cached + new, "cached_input_tokens": cached, "output_tokens": out}}}})

    def flush(self):
        with open(self.path, "a", encoding="utf-8") as fh:
            fh.writelines(self.lines)
        self.lines = []
        os.utime(self.path, (self.last, self.last))

    def prompt(self, t: float):
        if self.kind == "claude":
            self._add(t, {"type": "user", "message": {"role": "user", "content": "(invented task)"}})
        else:
            self._add(t, {"type": "event_msg", "payload": {"type": "task_started"}})
            self._add(t, {"type": "turn_context", "payload": {"cwd": self.cwd, "model": self.model}})
            self._add(t, {"type": "event_msg", "payload": {"type": "user_message", "message": "(invented task)"}})

    def tool(self, t: float):
        self.n += 1
        self.call, f = f"c{self.n}", self.rnd.choice(self.files)
        kind = self.rnd.choices(["read", "edit", "test", "run"], [4, 5, 2, 1])[0]
        self.testing = kind == "test"
        cmd = {"read": f"cat {f}", "test": "npm test" if ".ts" in "".join(self.files) else "pytest -q", "run": "make build"}.get(kind, "")
        if self.kind == "claude":
            name, inp = ("Bash", {"command": cmd}) if kind in ("test", "run") else ("Read" if kind == "read" else "Edit", {"file_path": os.path.join(self.cwd, f)})
            self._claude(t, "tool_use", {"type": "tool_use", "id": self.call, "name": name, "input": inp})
        elif kind == "edit":
            self._add(t, {"type": "response_item", "payload": {"type": "custom_tool_call", "name": "apply_patch", "call_id": self.call,
                                                               "input": f"*** Begin Patch\n*** Update File: {f}\n@@\n*** End Patch"}})
        else:
            self._add(t, {"type": "response_item", "payload": {"type": "function_call", "name": "exec_command", "call_id": self.call, "arguments": json.dumps({"cmd": cmd})}})

    def result(self, t: float):
        ok = self.rnd.random() < 0.8
        text = ("12 passed in 1.4s" if ok else "1 failed, 11 passed in 1.6s") if self.testing else "ok"
        if self.kind == "claude":
            self._add(t, {"type": "user", "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": self.call, "content": text, "is_error": not ok and self.testing}]}})
        else:
            self._add(t, {"type": "response_item", "payload": {"type": "function_call_output", "call_id": self.call, "output": text}})
            self._codex_tokens(t)
        self.call = None

    def answer(self, t: float):
        if self.kind == "claude":
            self._claude(t, "end_turn", {"type": "text", "text": "(invented answer)"})
        else:
            self._codex_tokens(t)
            self._add(t, {"type": "response_item", "payload": {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "(invented answer)"}]}})
            self._add(t, {"type": "event_msg", "payload": {"type": "task_complete"}})

    def work(self, t: float, until: float, finish: bool = True):
        """Tasks one after the other until the time is up; between two tasks someone reads the answer."""
        r = self.rnd
        while t < until:
            self.prompt(t)
            end = min(until, t + r.uniform(8, 40) * 60)
            t += r.uniform(5, 20)
            while t < end:
                self.tool(t)
                t += r.uniform(3, 100)
                self.result(min(t, until))
                t += r.uniform(4, 60)
            if t < until or finish:
                self.answer(min(t, until))
            t += r.uniform(1, 12) * 60


class Sample:
    def __init__(self, seed: int = 7, live: bool = True):
        self.rnd = random.Random(seed)
        self.home = tempfile.mkdtemp(prefix="agents-office-sample-")
        self._was = {"HOME": os.environ.get("HOME"), "live": procs.live_processes, "pids": procs.session_pids, "relay": external.relay, "cloud": external.cloud_settings}
        os.environ["HOME"] = self.home
        atexit.register(self.close)
        self._repos()
        self._history()
        self._quiet(random.Random(seed + 1))
        self._today()
        data = os.path.join(self.home, "data")
        os.makedirs(os.path.join(data, "hours"))
        with open(os.path.join(data, "hours", "own-prices.json"), "w", encoding="utf-8") as fh:    # invented subscriptions
            json.dump({"prices": [], "months": {time.strftime("%Y-%m", time.localtime(time.time() - 40 * 86400)): {"claude": 100, "codex": 50}}}, fh)
        self._cloud_hours(os.path.join(data, "hours", "cloud-hours.json"))
        with open(os.path.join(data, "hours", "leave.json"), "w", encoding="utf-8") as fh:      # an own link and one project ticked off
            json.dump({"done": {"p-" + hashlib.sha1(os.path.join(self.home, "Projects", "old-newsletter").encode()).hexdigest()[:10]: time.time() - 20 * 86400},
                       "links": {"l-0123456789": {"name": "Logo ideas", "url": "https://chatgpt.com/", "t": time.time() - 11 * 86400}}, "bots": {}}, fh)
        self.cfg = {**DEFAULTS, "company": "Example Studio", "sample": True, "stats": True, "claude_projects_dir": os.path.join(self.home, ".claude/projects"),
                    "codex_sessions_dir": os.path.join(self.home, ".codex/sessions"), "project_dirs": [os.path.join(self.home, "Projects")], "ignore_dirs": [],
                    "bots_file": "", "cloud": True, "cloud_file": "sample", "stats_file": os.path.join(data, "scoreboard.json"),
                    "categories_file": os.path.join(data, "categories.json"), "hours_dir": os.path.join(data, "hours"),
                    "categories": {c: [p[0] for p in (*PROJECTS, *QUIET) if p[1] == c] for c in ("Clients", "Products", "Internal")}, "language": self._language()}
        procs.live_processes = lambda max_age=3.0: self.procs
        procs.session_pids = lambda folder, live: self.pids
        external.relay = lambda cfg: self._cloud()
        external.cloud_settings = lambda cfg: ("https://relay.example", "")
        self._stop = threading.Event()
        if live:
            threading.Thread(target=self._keep_working, daemon=True).start()

    @staticmethod
    def _language() -> str:
        """The language from your settings is the only thing the sample mode takes over."""
        if os.environ.get("OFFICE_LANG"):
            return os.environ["OFFICE_LANG"]
        for name in ("office.local.json", "office.config.json"):
            try:
                with open(_expand(name), encoding="utf-8") as fh:
                    lang = json.load(fh).get("language")
                if lang:
                    return str(lang)
            except (OSError, ValueError, AttributeError):
                pass
        return "en"

    def close(self):
        if not self.home:
            return
        home, self.home = self.home, ""
        if hasattr(self, "_stop"):
            self._stop.set()
        procs.live_processes, procs.session_pids = self._was["live"], self._was["pids"]
        external.relay, external.cloud_settings = self._was["relay"], self._was["cloud"]
        if self._was["HOME"] is None:
            os.environ.pop("HOME", None)
        else:
            os.environ["HOME"] = self._was["HOME"]
        shutil.rmtree(home, ignore_errors=True)

    def _repos(self):
        now = time.time()
        for name, _, per_week, _, files in PROJECTS:
            self._repo(name, files, sorted(now - self.rnd.uniform(0.02, 29) * 86400 for _ in range(per_week * 6)), self.rnd)

    def _repo(self, name: str, files: list, times: list, rnd, changed: int | None = None):
        path = os.path.join(self.home, "Projects", name)
        for f in files:
            os.makedirs(os.path.dirname(os.path.join(path, f)), exist_ok=True)
        stream = ["blob\nmark :1\ndata 7\nsample\n\n"]
        for i, t in enumerate(times):
            msg = rnd.choice(SUBJECTS)
            who = f"Sample <you@example.com> {int(t)} +0000"
            stream.append(f"commit refs/heads/main\nauthor {who}\ncommitter {who}\ndata {len(msg)}\n{msg}\n" + "".join(f"M 100644 :1 {f}\n" for f in files) * (i == 0) + "\n")
        try:
            for args, text in ((["init", "-q", "-b", "main"], None), (["config", "user.email", "you@example.com"], None), (["fast-import", "--quiet"], "".join(stream)), (["reset", "-q", "--hard", "main"], None)):
                subprocess.run(["git", "-C", path, *args], input=text, text=True, capture_output=True, timeout=20, check=True)
        except (OSError, subprocess.SubprocessError):
            return  # without git: the office works, only branches and commits are missing
        for f in files[:rnd.randint(0, 3) if changed is None else changed]:
            with open(os.path.join(path, f), "a", encoding="utf-8") as fh:
                fh.write("changed\n")

    def _quiet(self, rnd):
        """Projects that are on leave or on holiday."""
        now = time.time()
        for name, part, kind, silent, stopped, changed, files in QUIET:
            end = now - silent * 86400
            self._repo(name, files, [end - 3 * 86400 + i * 86400 for i in range(3)], rnd, changed)
            for start in (end - 2.2 * 86400, end - 5400):
                last = start != end - 2.2 * 86400
                log = _Log(self.home, (name, part, 0, 0, files), kind, start, rnd)
                log.work(start, end if last else start + 3000)
                if last and stopped:
                    log.prompt(log.last + 30)
                    log.tool(log.last + 20)
                log.flush()

    def _history(self):
        midnight = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        for back in range(1, 30):
            day = midnight - back * 86400
            weekend = datetime.fromtimestamp(day + 43200).weekday() >= 5
            for p in PROJECTS:
                for kind, per_week in (("claude", p[2]), ("codex", p[3])):
                    if self.rnd.random() < per_week / 5 * (0.15 if weekend else 1):
                        start = day + self.rnd.uniform(8.5, 17) * 3600
                        log = _Log(self.home, p, kind, start, self.rnd)
                        log.work(start, start + self.rnd.uniform(25, 150) * 60)
                        log.flush()

    def _today(self):
        now = time.time()
        self.live, self.pids, self.procs = [], {}, []
        for i, (n, kind, state) in enumerate(STAFF):
            start = now - self.rnd.uniform(35, 150) * 60
            until = now - {"busy": 6, "waiting": self.rnd.uniform(60, 400), "break": self.rnd.uniform(1500, 9000)}[state]
            start = min(start, until - 1800)        # everyone in the office did some work first
            log = _Log(self.home, PROJECTS[n], kind, start, self.rnd)
            log.work(max(start, until - 5400) if state == "break" else start, until, finish=state != "busy")
            if state == "busy":
                if log.lines and '"end_turn"' in log.lines[-1] or '"task_complete"' in log.lines[-1]:
                    log.prompt(now - 5)
                if log.call is None:
                    log.tool(now - 3)
                self.live.append(log)
            log.flush()
            pid = 90001 + i
            if state != "break":
                self.procs.append({"pid": pid, "kind": kind, "etime": "01:00:00", "tty": None, "started": start - 60, "host": False, "cwd": log.cwd})
                if kind == "claude":
                    self.pids[log.sid] = pid

    def _cloud(self) -> list[dict]:
        now = time.time()
        step = int(now // 40)
        return [{"id": "sample1:", "source": "claude", "project": "fleet-dashboard", "event": "tool", "doing": ("coding", "testing", "reading")[step % 3], "t": now - 4, "since": now - now % 40, "ref": ""},
                {"id": "sample2:", "source": "claude", "project": "garden-planner", "event": "thinking", "doing": "", "t": now - 9, "since": now - 9, "ref": ""},
                {"id": "grok:", "source": "grok", "project": "weekly report", "event": "tool", "doing": "coding", "t": now - 20, "since": now - 300, "ref": ""},
                {"id": "muse:", "source": "muse", "project": "", "event": "done", "doing": "", "t": now - 1500, "since": now - 1500, "ref": ""}]

    def _cloud_hours(self, path: str):
        """Times that invented cloud sessions reported, one of them without a project name."""
        rows, day = {}, 86400
        for i in range(24):
            a = time.time() - (i + 1) * day * 0.9
            name = "" if i == 2 else ("fleet-dashboard", "garden-planner")[i % 2]
            rows[f"sample{i}:"] = [[int(a * 1000), int((a + self.rnd.uniform(12, 70) * 60) * 1000), name, ""]]
        a = time.time() - 4.5 * day
        rows["quiet1:"] = [[int(a * 1000), int((a + 2400) * 1000), "ticket-counter", ""]]
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"since": int((time.time() - 25 * day) * 1000), "links": {}, "rows": rows}, fh)

    def _keep_working(self):
        """Every few seconds someone takes a next step, so the office moves like a real working day."""
        nxt = {id(log): time.time() + self.rnd.uniform(2, 15) for log in self.live}
        while not self._stop.wait(1):
            now = time.time()
            for log in self.live:
                if now < nxt[id(log)]:
                    continue
                try:
                    if log.call:
                        log.result(now)
                        nxt[id(log)] = now + self.rnd.uniform(1, 5)
                    else:
                        log.tool(now)
                        nxt[id(log)] = now + self.rnd.uniform(6, 35)
                    log.flush()
                except OSError:
                    return  # the folder is already gone
