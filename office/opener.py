"""From figure to the real work: bring the right window to the front or resume a session (macOS only).

The browser only sends the id of an agent or project. The server looks up folders, sessions and processes itself;
a path or command from the browser is never executed.
"""
from __future__ import annotations

import os
import re
import shlex
import subprocess
import sys
import tempfile
import unicodedata
from urllib.parse import quote

from .i18n import t as t_

_ID = re.compile(r"[A-Za-z0-9-]{8,80}")
_TTY = re.compile(r"ttys\d+")
_APP_ROOTS = ("/Applications/", "/System/Applications/", os.path.expanduser("~/Applications/"))

_FOCUS = {
    "Terminal": '''tell application "Terminal"
  repeat with w in windows
    repeat with t in tabs of w
      if tty of t is "/dev/%s" then
        set selected of t to true
        set index of w to 1
        activate
        return "ok"
      end if
    end repeat
  end repeat
end tell''',
    "iTerm": '''tell application "iTerm"
  repeat with w in windows
    repeat with t in tabs of w
      repeat with s in sessions of t
        if tty of s is "/dev/%s" then
          select w
          select t
          select s
          activate
          return "ok"
        end if
      end repeat
    end repeat
  end repeat
end tell''',
}
NO_PERMISSION = ("macOS still blocks this. Allow it in System Settings > Privacy & Security > Automation, "
                 "under Agents Office, Terminal or Python.")


class OpenError(Exception):
    pass


def _run(cmd: list[str], timeout: float = 60) -> str:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError) as exc:
        raise OpenError(t_("Opening failed.")) from exc
    if r.returncode:
        raise OpenError(t_(NO_PERMISSION if "-1743" in r.stderr else "Opening failed."))
    return r.stdout.strip()


def owner_app(pid: int, table: str | None = None) -> str | None:
    """The app a process runs in: the first program up the process tree that lives in an Applications folder."""
    rows = {}
    for ln in (table if table is not None else _run(["ps", "-axo", "pid=,ppid=,comm="], 5)).splitlines():
        bits = ln.split(None, 2)
        if len(bits) == 3 and bits[0].isdigit() and bits[1].isdigit():
            rows[int(bits[0])] = (int(bits[1]), bits[2])
    for _ in range(25):
        if pid not in rows:
            return None
        pid = rows[pid][0]
        comm = rows.get(pid, (0, ""))[1]
        if comm.startswith(_APP_ROOTS) and ".app/" in comm:
            return comm.split(".app/")[0] + ".app"
    return None


def resume_command(a: dict) -> str:
    sid, cwd = str(a.get("resume_id") or ""), a.get("cwd") or ""
    if not _ID.fullmatch(sid):
        raise OpenError(t_("No session is known for this agent to resume."))
    if any(unicodedata.category(c) in ("Cc", "Cs", "Zl", "Zp") for c in cwd):   # a control character would be typed into the Terminal as a key
        raise OpenError(t_("The name of this project folder contains characters that are not safe to type into the Terminal."))
    if not os.path.isdir(cwd):
        raise OpenError(t_("The project folder of this session no longer exists."))
    tool = f"claude --resume {sid}" if a["kind"] == "claude" else f"codex resume {sid}"
    return f"cd {shlex.quote(cwd)} && {tool}"


def how(a: dict) -> str:
    """What happens on a click; the browser turns this into the button label."""
    if a.get("tty"):
        return "window"
    if a["kind"] == "codex" and (a.get("host") or not a.get("pid")):
        return "codex"
    return "app" if a.get("pid") else "resume"


def _script(cmd: str) -> str:
    """A small file for the Terminal that cleans itself up. Unlike AppleScript this needs no permission from macOS."""
    fd, path = tempfile.mkstemp(prefix="agents-office-", suffix=".command")      # only readable by you
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(f'#!/bin/zsh\nrm -f -- "$0"\n{cmd}\nexec zsh -l\n')
    os.chmod(path, 0o700)
    return path


def open_agent(a: dict) -> str:
    mode = how(a)
    if mode == "codex":
        if not _ID.fullmatch(str(a.get("resume_id") or "")):
            raise OpenError(t_("No session is known for this agent."))
        _run(["open", "codex://threads/" + a["resume_id"]])
        return t_("Opened in the Codex app.")
    if mode == "resume":
        _run(["open", "-a", "Terminal", _script(resume_command(a))])
        return t_("Session resumed in a new Terminal window.")
    app = owner_app(a["pid"])
    if not app:
        raise OpenError(t_("Cannot tell in which window this agent runs (because of tmux, for example)."))
    name = os.path.basename(app)[:-4]
    if mode == "window" and name in _FOCUS and _TTY.fullmatch(a["tty"]):
        if _run(["osascript", "-e", _FOCUS[name] % a["tty"]]) == "ok":
            return t_("The window is now in front.")
    _run(["open", "-a", app])
    return t_("{app} is now in front. Pick the session there yourself.", app=name)


def recall(t: dict | None, live: dict | None = None) -> str:
    """Come back: open the old conversation, or prepare a new one in the same folder. Nothing is ever sent."""
    if sys.platform != "darwin":
        raise OpenError(t_("Opening windows only works on a Mac."))
    if not t:
        raise OpenError(t_("The office no longer knows this project."))
    if not os.path.isdir(t["folder"]):
        raise OpenError(t_("The project folder no longer exists on this computer, so coming back is not possible."))
    a = t.get("agent")
    if a:
        return open_agent({**a, **(live or {})}) + " " + t_("Give your instruction and the agent goes back to work.")
    folder, ask = quote(t["folder"], safe=""), quote(t["ask"], safe="")
    codex = t["kind"] == "codex"
    _run(["open", f"codex://threads/new?path={folder}&prompt={ask}" if codex else f"claude://code/new?folder={folder}&q={ask}"])
    return t_("The old conversation is gone. A new one is ready in {app}; read the question and send it yourself.", app="Codex" if codex else "Claude")


def open_project(path: str, action: str) -> str:
    if not path or not os.path.isdir(path):
        raise OpenError(t_("This project folder is not on this computer."))
    if action == "new":
        _run(["open", "claude://code/new?folder=" + quote(path, safe="")])
        return t_("Claude opens a new session in this project.")
    # -R reveals the folder in Finder; that way a folder that is really an app is never launched
    _run(["open", "-R", path])
    return t_("Project folder opened in Finder.")


def handle(priv: dict, body: dict) -> str:
    if sys.platform != "darwin":
        raise OpenError(t_("Opening windows only works on a Mac."))
    if body.get("agent"):
        a = priv.get("agents", {}).get(str(body["agent"]))
        if not a:
            raise OpenError(t_("This agent is gone."))
        return open_agent(a)
    return open_project(priv.get("projects", {}).get(str(body.get("project")), ""), str(body.get("action")))
