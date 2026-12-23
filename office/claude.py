"""Parser for Claude Code sessions (~/.claude/projects/**/*.jsonl), including subagent logs."""
from __future__ import annotations

import os
from urllib.parse import urlparse

from .classify import CLAUDE_TOOLS, CODING, READING, RUNNING, TESTING, WAITING, classify_command, outcome_of
from .events import make_event, parse_ts
from .i18n import t as t_
from .redact import cmd_head, safe_path, short

SPECIAL = {"Task": "Delegates to a subagent", "Agent": "Delegates to a subagent", "TodoWrite": "Updates the plan",
           "ToolSearch": "Looks for a tool", "Monitor": "Watches a process", "ScheduleWakeup": "Schedules a follow-up",
           "TaskStop": "Stops a process", "Skill": "Uses a skill", "ExitPlanMode": "Finishes the plan"}


def _tool_event(t, name, inp, cwd):
    inp = inp if isinstance(inp, dict) else {}
    kind = CLAUDE_TOOLS.get(name)
    target = ""
    if name == "Bash":
        cmd = inp.get("command", "")
        kind = classify_command(cmd)
        target = cmd_head(cmd, cwd)
    elif name in ("Read", "Edit", "Write", "MultiEdit"):
        target = safe_path(inp.get("file_path") or inp.get("path"), cwd)
    elif name in ("NotebookEdit", "NotebookRead"):
        target = safe_path(inp.get("notebook_path"), cwd)
    elif name in ("Grep", "LS"):
        target = safe_path(inp.get("path"), cwd) if inp.get("path") else "code"
    elif name == "Glob":
        target = short(inp.get("pattern"), 40)
    elif name == "WebFetch":
        try:
            target = urlparse(str(inp.get("url", ""))).hostname or "web"
        except ValueError:
            target = "web"
    elif name == "WebSearch":
        target = "web"
    elif name == "AskUserQuestion":
        target = t_("question for you")
    elif kind is None:
        kind = RUNNING
        target = t_(SPECIAL[name]) if name in SPECIAL else name.split("__")[-1] if name.startswith("mcp__") else name
    return make_event(t, kind, name, target)


def _text_of(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(c.get("text", "") for c in content if isinstance(c, dict) and isinstance(c.get("text"), str))
    return ""


# User lines that do not start a turn of the model (local slash commands and the like)
_NO_TURN = ("<local-command", "<command-name>", "<command-message>", "<bash-stdout>", "<bash-stderr>")
_INTERRUPT = "[Request interrupted by user"


def is_subagent_path(path: str) -> bool:
    return "/subagents/" in path.replace(os.sep, "/")


def parse_claude(records, path):
    """Returns a session dict with normalised events; no message text.

    turn_open  = it is still the model's turn (a prompt or tool result without a closing answer)
    open_tool  = last tool call without a result in the log (so still running)
    """
    sub = is_subagent_path(path)
    sess = {"source": "claude", "file": path, "session_id": None, "cwd": None, "branch": None,
            "events": [], "first_t": None, "last_t": None, "end_turn": False, "end_sure": True,
            "turn_open": False, "open_tool": None, "sub": sub, "parent_id": None}
    events = sess["events"]
    pending = {}  # tool_use_id -> event (all tools, until the result arrives)
    for rec in records:
        rtype = rec.get("type")
        if rec.get("sessionId"):
            sess["session_id"] = rec["sessionId"]
        if rec.get("cwd"):
            sess["cwd"] = rec["cwd"]
        if rec.get("gitBranch") and rec.get("gitBranch") != "HEAD":
            sess["branch"] = rec["gitBranch"]
        if rtype not in ("user", "assistant"):
            continue
        t = parse_ts(rec.get("timestamp"))
        if t is None:
            continue
        if rec.get("isSidechain") and not sub:
            continue
        sess["first_t"] = sess["first_t"] or t
        sess["last_t"] = t
        msg = rec.get("message") or {}
        content = msg.get("content")
        cwd = rec.get("cwd") or sess["cwd"]
        if rtype == "assistant":
            if not isinstance(content, list):
                continue
            had_tool = had_text = False
            if msg.get("model") and not str(msg["model"]).startswith("<"):
                sess["model"] = msg["model"]
            for item in content:
                if not isinstance(item, dict):
                    continue
                if item.get("type") == "tool_use":
                    had_tool = True
                    ev = _tool_event(t, item.get("name", "?"), item.get("input"), cwd)
                    if item.get("id"):
                        pending[item["id"]] = ev
                    events.append(ev)
                elif item.get("type") == "text" and (item.get("text") or "").strip():
                    had_text = True
                    if not events or events[-1]["kind"] != "message" or events[-1]["t"] != t:
                        events.append(make_event(t, "message", "", ""))
            stop = msg.get("stop_reason")
            # A thinking block on its own does not end the turn; text without a stop_reason is uncertain.
            sess["end_turn"] = (not had_tool) and (stop in ("end_turn", "stop_sequence", "refusal") or (stop is None and had_text))
            sess["end_sure"] = stop is not None
            sess["turn_open"] = not sess["end_turn"]
        else:  # user
            if isinstance(content, list) and any(isinstance(c, dict) and c.get("type") == "tool_result" for c in content):
                for c in content:
                    if isinstance(c, dict) and c.get("type") == "tool_result":
                        ev = pending.pop(c.get("tool_use_id"), None)
                        if ev is not None and ev["kind"] == TESTING:
                            res = outcome_of(_text_of(c.get("content")), bool(c.get("is_error")))
                            if res:
                                ev["result"] = res
                sess["end_turn"] = False
                sess["turn_open"] = True
            elif rec.get("isMeta") or rec.get("isCompactSummary"):
                continue
            elif _text_of(content).strip():
                text = _text_of(content).lstrip()
                pending.clear()
                if text.startswith(_INTERRUPT):
                    events.append(make_event(t, "done", "", t_("interrupted")))
                    sess["end_turn"], sess["turn_open"] = True, False
                elif text.startswith(_NO_TURN):
                    continue
                else:
                    events.append(make_event(t, "prompt", "", ""))
                    sess["end_turn"], sess["turn_open"] = False, True
    sess["open_tool"] = list(pending.values())[-1] if pending and sess["turn_open"] else None
    if sub:  # sessionId in a subagent log points at the parent; the file name is its own identity
        sess["parent_id"] = sess["session_id"]
        sess["session_id"] = os.path.splitext(os.path.basename(path))[0]
    if not sess["session_id"]:
        sess["session_id"] = os.path.splitext(os.path.basename(path))[0]
    return sess
