"""Live claude/codex processes via ps (cwd via /proc or lsof). Command-line arguments are never passed on."""
from __future__ import annotations

import json
import os
import subprocess
import time

_cache = {"t": 0.0, "data": []}


def _run(cmd, timeout=3) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=timeout).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def _cwds(pids: list[int]) -> dict[int, str]:
    """Working directory per process; on macOS with a single lsof call instead of one per process."""
    out = {}
    for pid in pids:
        try:
            out[pid] = os.readlink(f"/proc/{pid}/cwd")
        except OSError:
            pass
    rest = [p for p in pids if p not in out]
    if rest and not os.path.isdir("/proc"):
        cur = None
        for ln in _run(["lsof", "-a", "-p", ",".join(map(str, rest)), "-d", "cwd", "-Fpn"], 5).splitlines():
            if ln.startswith("p") and ln[1:].isdigit():
                cur = int(ln[1:])
            elif ln.startswith("n") and cur is not None:
                out[cur] = ln[1:]
    return out


def _kind_of_path(path: str) -> str | None:
    p = path.replace("\\", "/")
    name = os.path.basename(p)
    # The Claude desktop app itself (capital C, Electron) is not an agent; the 'claude' it ships with is.
    if name == "Claude" or name.startswith("Claude Helper"):
        return None
    low = name.lower()
    if low.startswith("codex-") and low.endswith(("-host", "-sandbox", "-proxy")):   # helpers next to an agent
        return None
    if low == "claude" or low.startswith("claude-code") or "/@anthropic-ai/claude-code" in p or "/claude/versions/" in p:
        return "claude"
    if low == "codex" or low.startswith("codex-") or "/@openai/codex" in p:
        return "codex"
    return None


def _kind(args: str, comm: str = "") -> str | None:
    """Recognise claude/codex by the executable (`comm`, may contain spaces) or by the node script."""
    if comm:
        k = _kind_of_path(comm)
        if k:
            return k
        if "/" in comm and os.path.basename(comm) not in ("node", "bun", "deno"):
            return None
    parts = args.split()
    if not parts:
        return None
    k = _kind_of_path(parts[0])
    if k:
        return k
    if os.path.basename(parts[0]) in ("node", "bun", "deno") and len(parts) > 1:
        return _kind_of_path(parts[1])
    return None


def _is_helper(args: str) -> bool:
    """MCP servers and built-in search helpers are not agents."""
    parts = args.split()
    return bool(parts) and (os.path.basename(parts[0]) in ("ugrep", "rg", "bfs") or parts[1:2] in (["mcp"], ["mcp-server"]))


def _started(etime: str, now: float) -> float:
    """Start time from ps etime ([[dd-]hh:]mm:ss)."""
    days, _, rest = etime.rpartition("-")
    try:
        secs = 0
        for part in rest.split(":"):
            secs = secs * 60 + int(part)
        return now - secs - int(days or 0) * 86400
    except ValueError:
        return 0.0


def live_processes(max_age: float = 3.0) -> list[dict]:
    now = time.time()
    if now - _cache["t"] < max_age:
        return _cache["data"]
    comms = {}
    for ln in _run(["ps", "-axo", "pid=,comm="]).splitlines():
        pid, _, comm = ln.strip().partition(" ")
        if pid.isdigit():
            comms[int(pid)] = comm.strip()
    found = []
    me = os.getpid()
    for ln in _run(["ps", "-axo", "pid=,tty=,etime=,args="]).splitlines():
        bits = ln.strip().split(None, 3)
        tty = bits.pop(1) if len(bits) > 1 else ""
        if len(bits) < 3 or not bits[0].isdigit() or int(bits[0]) == me:
            continue
        pid = int(bits[0])
        kind = _kind(bits[2], comms.get(pid, ""))
        if not kind or _is_helper(bits[2]):
            continue
        # app-server: one Codex process that runs several sessions (Codex app, IDE extension)
        found.append({"pid": pid, "kind": kind, "etime": bits[1], "tty": tty if tty.startswith("ttys") else None, "started": _started(bits[1], now),
                      "host": kind == "codex" and "app-server" in bits[2]})
    cwds = _cwds([p["pid"] for p in found])
    for p in found:
        p["cwd"] = cwds.get(p["pid"])
    _cache.update(t=now, data=found)
    return found


def session_pids(claude_projects_dir: str | None, live: list[dict]) -> dict[str, int]:
    """session id -> pid from ~/.claude/sessions/<pid>.json (newer Claude Code), only while the process is alive."""
    if not claude_projects_dir:
        return {}
    base = os.path.join(os.path.dirname(claude_projects_dir.rstrip("/")), "sessions")
    alive = {p["pid"] for p in live if p["kind"] == "claude"}
    out = {}
    for pid in alive:
        try:
            with open(os.path.join(base, f"{pid}.json"), encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and isinstance(data.get("sessionId"), str):
            out[data["sessionId"]] = pid
    return out
