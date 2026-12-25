"""Sources outside the log files: `claude agents --json`, Codex cloud and the relay for cloud agents.

Every source runs in its own background thread, so a slow or missing source never holds up the office.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.request
from urllib.parse import urlparse

from .events import iso
from .i18n import t as t_
from .redact import redact

EXTRA_PATH = ["~/.local/bin", "~/.claude/local", "/opt/homebrew/bin", "/usr/local/bin", "~/.npm-global/bin", "~/.bun/bin"]
WORK = ("reading", "coding", "testing", "running")
CLOUD_SILENT_S = 3600   # silent for longer with an open tool: then we no longer believe the report
CLOUD_THINK_S = 900
CLOUD_DONE_S = 6 * 3600


# Personal agents that only run in their maker's cloud; they report in themselves through their connector.
BOTS = {"muse": ("Muse", "Meta"), "dots": ("Dots", "OpenAI"), "grok": ("Grok Bot", "xAI")}
BOT_SILENT_S = 1800     # no report for longer: then we no longer say it is busy


class Poller:
    """Calls `fetch()` every `every` seconds; `value` stays None as long as it never succeeded."""

    def __init__(self, fetch, every: float, keep: float):
        self.fetch, self.every, self.keep = fetch, every, keep
        self.value, self.ok_t = None, 0.0
        self.error = ""
        threading.Thread(target=self._loop, daemon=True).start()

    def _loop(self):
        fails = 0
        while True:
            try:
                self.value, self.ok_t, self.error, fails = self.fetch(), time.time(), "", 0
            except Exception as exc:  # noqa: BLE001 - source missing or broken: try again later
                self.error, fails = type(exc).__name__, fails + 1
            time.sleep(min(300.0, self.every * 2 ** min(fails, 5)))

    def get(self):
        return self.value if time.time() - self.ok_t < self.keep else None


def _run_cli(name: str, args: list[str], timeout: float) -> str:
    path = os.pathsep.join([os.environ.get("PATH", "")] + [os.path.expanduser(p) for p in EXTRA_PATH])
    exe = shutil.which(name, path=path)
    if not exe:
        raise FileNotFoundError(name)
    res = subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL,
                         cwd=os.path.expanduser("~"), env=dict(os.environ, PATH=path))
    if res.returncode:
        raise RuntimeError(name)
    return res.stdout


_supported: dict = {}


def _require(name: str, args: list[str], word: str):
    """Older versions do not know the command; `--help` is always a safe way to ask first."""
    if not _supported.get(name):
        if word not in _run_cli(name, [*args, "--help"], 15):
            raise RuntimeError("not supported")
        _supported[name] = True


def claude_agents():
    _require("claude", ["agents"], "--json")
    data = json.loads(_run_cli("claude", ["agents", "--json"], 15))
    if not isinstance(data, list):
        raise ValueError("unknown format")
    return {str(a["sessionId"]): {"status": a.get("status"), "state": a.get("state"), "waiting_for": a.get("waitingFor")}
            for a in data if isinstance(a, dict) and a.get("sessionId")}


def codex_cloud():
    _require("codex", ["cloud", "list"], "--json")
    data = json.loads(_run_cli("codex", ["cloud", "list", "--json", "--limit", "20"], 30))
    tasks = data.get("tasks") if isinstance(data, dict) else data
    if not isinstance(tasks, list):
        raise ValueError("unknown format")
    out = []
    for t in tasks:
        if not isinstance(t, dict) or not t.get("id"):
            continue
        # The title is often your prompt; we do not show it.
        env = str(t.get("environment_label") or "").rstrip("/").split("/")[-1]
        out.append({"id": "codex:" + str(t["id"]), "source": "codex", "project": env,
                    "event": "thinking" if t.get("status") == "pending" else "done", "from_list": True})
    return out


def cloud_settings(cfg) -> tuple[str, str]:
    """URL and key from cloud.json (never in git, never in the browser)."""
    try:
        with open(cfg.get("cloud_file") or "", encoding="utf-8") as fh:
            d = json.load(fh)
        url = str(d.get("url") or "")
        to = urlparse(url)
        if to.hostname and (to.scheme == "https" or to.scheme == "http" and to.hostname == "127.0.0.1"):      # the key only goes over https, or stays on this computer
            return url.rstrip("/"), str(d.get("token") or "")
    except (OSError, ValueError, AttributeError):
        pass
    return "", ""


def relay(cfg):
    url, token = cloud_settings(cfg)
    if not url:
        raise FileNotFoundError("cloud.json")
    req = urllib.request.Request(url + "/v1/status")
    req.add_unredirected_header("Authorization", "Bearer " + token)     # never to an address the relay sends us on to
    with urllib.request.urlopen(req, timeout=8) as r:
        d = json.loads(r.read(1_000_000))
    skew = time.time() - float(d["now"])
    return [dict(a, t=float(a["t"]) + skew, since=float(a.get("since") or a["t"]) + skew) for a in d["agents"]]


class External:
    def __init__(self, cfg):
        self.cfg = cfg
        self.claude = Poller(claude_agents, 10, 40) if cfg.get("claude_cli") else None
        self.codex = Poller(codex_cloud, 45, 240) if cfg.get("codex_cloud") else None
        self.relay = Poller(lambda: relay(cfg), 4, 60) if cfg.get("cloud") and cfg.get("cloud_file") else None

    def snapshot(self) -> dict:
        def val(p):
            return p.get() if p else None
        return {"claude": val(self.claude), "claude_t": self.claude.ok_t if self.claude else 0.0, "codex": val(self.codex), "relay": val(self.relay),
                "relay_configured": bool(self.relay and cloud_settings(self.cfg)[0])}


def local_status(ext: dict, session_id, last_t: float, now: float, waiting_s: float, status: str, activity: str):
    """Claude Code itself knows whether a session is busy or waiting for you; the log cannot tell the difference.

    Returns (status, activity, reason), or None if the log is newer or Claude Code reports nothing.
    """
    own = (ext.get("claude") or {}).get(str(session_id))
    if not own or last_t > (ext.get("claude_t") or 0) - 3:
        return None
    if own["status"] == "waiting" and status != "waiting":
        return "waiting", "waiting", t_("Claude Code itself reports that this session is waiting for your permission."
                                         if own.get("waiting_for") == "permission prompt" else "Claude Code itself reports that this session is waiting for you.")
    if own["status"] == "busy" and status != "active":
        return "active", "thinking", t_("Claude Code itself reports that this session is busy.")
    if own["status"] == "idle" and status == "active":
        wait = now - last_t < waiting_s
        return ("waiting", "waiting", t_("Claude Code reports that the turn is finished; it is your move.")) if wait else \
               ("idle", "idle", t_("Claude Code reports that this session is doing nothing."))
    return None


def cloud_agents(ext: dict, now: float, waiting_s: float = 900) -> list[dict]:
    """Reports -> agents for the office. Only what was reported recently enough counts as work."""
    out = []
    relayed = [a for a in ext.get("relay") or [] if a.get("source") not in BOTS]
    alive: dict = {}  # a subagent that reports proves that the main session is still running too
    for a in relayed:
        k = str(a.get("id") or "").split(":", 1)[0]
        alive[k] = max(alive.get(k, 0), a.get("t") or 0)
    for a in relayed + (ext.get("codex") or []):
        listed, ev = a.get("from_list"), a.get("event")
        t = now if listed and ev == "thinking" else a.get("t")
        if t is None:
            continue  # done according to the list: no evidence of when, so do not show it
        if ev == "tool":
            t = max(t, alive.get(str(a.get("id") or "").split(":", 1)[0], 0))
        age = now - t
        sub = str(a.get("id") or "").split(":", 1)[-1] != "" and not listed
        if ev == "waiting" and age < CLOUD_SILENT_S:
            status, act = "waiting", "waiting"
        elif ev == "tool" and age < CLOUD_SILENT_S:
            status, act = "active", a.get("doing") if a.get("doing") in WORK else "running"
        elif ev == "thinking" and age < CLOUD_THINK_S:
            status, act = "active", "thinking"
        elif ev == "done" and not sub and not listed and age < waiting_s:
            status, act = "waiting", "waiting"
        elif not sub and age < CLOUD_DONE_S:
            status, act = "idle", "idle"
        else:
            continue
        kind = "codex" if a.get("source") == "codex" else "claude"
        brand = "Codex" if kind == "codex" else "Claude"
        ago = int(age // 60)
        ref = str(a.get("ref") or "")
        link = "https://claude.ai/code/" + ref if re.fullmatch(r"session_[A-Za-z0-9]{8,60}", ref) else \
            "https://chatgpt.com/codex" if kind == "codex" else "https://claude.ai/code"
        out.append({
            "link": link, "link_exact": link.endswith(ref) and bool(ref),
            "id": "cloud-" + str(a["id"])[:90], "kind": kind, "place": "cloud", "sub": sub, "parent_session": None,
            "role": "reviewer" if kind == "claude" else "builder", "role_name": t_("{name} in the cloud", name=brand) + (" (subagent)" if sub else ""),
            "name": t_("{name} in the cloud", name=brand), "project_name": redact(str(a.get("project") or ""))[:60] or None, "project": None,
            "status": status, "activity": act, "tool": "", "target": "",
            "tool_t": t if ev == "tool" else None, "open_since": a.get("since") if status == "active" and ev == "tool" else None,
            "reason": (t_("Codex cloud reports that this task is still running.") if listed else
                       t_("The cloud session reported this itself, {ago}; a cloud process cannot be checked from here.",
                          ago=t_("just now") if ago < 1 else t_("{n} min ago", n=ago))),
            "test_result": None, "test_t": None, "branch": None, "model": None, "last_t": t, "last_ts": iso(t), "pid": None,
            "session_id": None, "truncated": False, "source_file": "codex cloud list" if listed else "relay", "evidence": "", "events": [],
        })
    return out


def bot_key(token: str, bot: str) -> str:
    """Key with which one bot can only report its own status; the relay derives the same one."""
    return hmac.new(token.encode(), f"bot:{bot}".encode(), hashlib.sha256).hexdigest()[:40]


def bot_links(cfg) -> list[dict]:
    url, token = cloud_settings(cfg)
    return [{"id": b, "name": n, "maker": m, "url": f"{url}/mcp/{b}/{bot_key(token, b)}"} for b, (n, m) in BOTS.items()] if url and token else []


def relay_bots(ext: dict, now: float) -> list[dict]:
    """Muse, Dots and Grok Bot. Only shown if they reported at least once in the last 24 hours."""
    out = []
    for a in ext.get("relay") or []:
        if a.get("source") not in BOTS:
            continue
        name, maker = BOTS[a["source"]]
        age, ev = now - a["t"], a.get("event")
        fresh = age < BOT_SILENT_S
        status = "active" if ev in ("tool", "thinking") and fresh else "waiting" if ev == "waiting" and age < CLOUD_SILENT_S else "idle"
        act = (a["doing"] if a.get("doing") in WORK else "running" if ev == "tool" else "thinking") if status == "active" else status
        role = "director" if a["source"] == "grok" else "specialist"
        ago = t_("just now") if age < 60 else t_("{n} min ago", n=int(age // 60)) if age < 7200 else t_("{n} h ago", n=int(age // 3600))
        reason = t_("{name} reported this itself, {ago}. Whether it is true cannot be checked from here.", name=name, ago=ago)
        if ev in ("tool", "thinking") and not fresh:
            reason = t_("{name} reported a start {ago} and nothing since, so it is not shown as busy.", name=name, ago=ago)
        out.append({
            "id": "bot-" + a["source"], "kind": "bot", "role": role, "role_name": t_("Personal agent by {maker}", maker=maker), "place": "cloud",
            "name": name, "title": t_("in {maker}'s cloud", maker=maker), "project": None, "project_name": redact(str(a.get("project") or ""))[:60] or None,
            "status": status, "activity": act, "tool": "", "target": redact(str(a.get("project") or ""))[:60] if status == "active" else "",
            "tool_t": a["t"], "open_since": a.get("since") if status == "active" else None, "reason": reason, "test_result": None, "branch": None,
            "last_t": a["t"], "last_ts": iso(a["t"]), "pid": None, "session_id": None, "source_file": "relay", "evidence": reason, "events": [],
        })
    return out
