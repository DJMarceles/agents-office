"""Parser for Codex CLI sessions (~/.codex/sessions/**/*.jsonl)."""
from __future__ import annotations

import json
import re

from .classify import CODING, PRIORITY, READING, RUNNING, TESTING, WAITING, classify_command, outcome_of
from .events import make_event, parse_ts
from .i18n import t as t_
from .redact import cmd_head, safe_path

_PATCH_FILE = re.compile(r"\*\*\* (?:Update|Add|Delete) File: ([^\n\\]+)")
_JS_CALL = re.compile(r"tools\.(\w+)\(")
_JS_CMD = re.compile(r"\bcmd\s*:\s*(\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)", re.S)
_SHELL_TOOLS = {"shell", "exec_command", "container.exec", "local_shell", "unified_exec", "run_command"}
_WAIT_INPUT = {"request_user_input", "request_user_input_async", "ask_user"}


def _unquote(lit: str) -> str:
    body = lit[1:-1]
    if lit[0] == '"':
        try:
            return json.loads(lit)
        except ValueError:
            pass
    return body.replace("\\n", "\n").replace("\\'", "'").replace("\\`", "`").replace('\\"', '"')


def _patch_event(t, text, cwd, tool="apply_patch"):
    files = [safe_path(f.strip(), cwd) for f in _PATCH_FILE.findall(text or "")]
    target = files[0] if files else "patch"
    if len(files) > 1:
        target += f" +{len(files) - 1}"
    return make_event(t, CODING, tool, target)


def _shell_event(t, cmd, cwd, tool):
    if isinstance(cmd, list):
        joined = cmd[2] if len(cmd) >= 3 and str(cmd[1]) in ("-lc", "-c") else " ".join(map(str, cmd))
    else:
        joined = str(cmd or "")
    if "apply_patch" in joined and "*** Begin Patch" in joined:
        return _patch_event(t, joined, cwd, tool)
    return make_event(t, classify_command(joined), tool, cmd_head(cmd, cwd))


def _exec_event(t, src, cwd):
    """Codex 'exec' (JS runtime): pick the most meaningful sub-action."""
    src = src or ""
    calls = _JS_CALL.findall(src)
    cmds = [_unquote(m) for m in _JS_CMD.findall(src)]
    cands = []
    if "apply_patch" in calls:
        cands.append(_patch_event(t, src, cwd, "apply_patch"))
    for c in cmds:
        cands.append(_shell_event(t, c, cwd, "exec_command"))
    if not cands:
        if any(c.startswith("web") or "firecrawl" in c or "fetch" in c for c in calls):
            return make_event(t, READING, "web", "web")
        if "write_stdin" in calls:
            return make_event(t, RUNNING, "write_stdin", t_("input to a process"))
        return make_event(t, RUNNING, "exec", calls[0] if calls else "script")
    best = max(cands, key=lambda e: PRIORITY.get(e["kind"], 0))
    extra = len(cands) - 1
    if extra and best["target"]:
        tgt = best["target"]
        best["target"] = (tgt[:70] + "…" if len(tgt) > 71 else tgt) + f" (+{extra})"
    return best


def _output_text(out) -> str:
    if isinstance(out, str):
        try:
            j = json.loads(out)
            if isinstance(j, dict):
                return str(j.get("output", "")) + "\n" + str((j.get("metadata") if isinstance(j.get("metadata"), dict) else {}).get("exit_code", ""))
        except ValueError:
            return out
        return out
    if isinstance(out, list):
        return "\n".join(o.get("text", "") for o in out if isinstance(o, dict) and isinstance(o.get("text"), str))
    if isinstance(out, dict):
        return str(out.get("output", ""))
    return ""


def parse_codex(records, path):
    sess = {"source": "codex", "file": path, "session_id": None, "cwd": None, "branch": None, "model": None,
            "events": [], "first_t": None, "last_t": None, "end_turn": False, "end_sure": True,
            "turn_open": False, "open_tool": None, "sub": False, "parent_id": None}
    events = sess["events"]
    pending = {}  # call_id -> event (all tools, until the output arrives)
    saw_meta = saw_task = False
    for rec in records:
        rtype = rec.get("type")
        p = rec.get("payload") if isinstance(rec.get("payload"), dict) else {}
        t = parse_ts(rec.get("timestamp"))
        if rtype == "session_meta":
            if saw_meta:
                continue  # a derived session repeats the metadata of its parent
            saw_meta = True
            src = p.get("source") if isinstance(p.get("source"), dict) else {}
            if src.get("subagent"):
                sess["sub"] = True
                spawn = src["subagent"].get("thread_spawn") if isinstance(src["subagent"], dict) else None
                sess["parent_id"] = (spawn or {}).get("parent_thread_id")
            sess["session_id"] = (p.get("id") if sess["sub"] else None) or p.get("session_id") or p.get("id") or sess["session_id"]
            sess["cwd"] = p.get("cwd") or sess["cwd"]
            git = p.get("git") if isinstance(p.get("git"), dict) else {}
            sess["branch"] = git.get("branch") or sess["branch"]
            continue
        if rtype == "turn_context":
            sess["cwd"] = p.get("cwd") or sess["cwd"]
            sess["model"] = p.get("model") or sess["model"]
            continue
        if t is None:
            continue
        cwd = sess["cwd"]
        ev = None
        ptype = p.get("type")
        if rtype == "response_item":
            name = p.get("name") or ""
            if ptype == "function_call":
                try:
                    args = json.loads(p.get("arguments") or "{}")
                except ValueError:
                    args = {}
                args = args if isinstance(args, dict) else {}
                if name in _SHELL_TOOLS or "command" in args or "cmd" in args:
                    ev = _shell_event(t, args.get("cmd") or args.get("command"), cwd, name or "shell")
                elif name == "apply_patch":
                    ev = _patch_event(t, args.get("input") or args.get("patch") or "", cwd)
                elif name in _WAIT_INPUT:
                    ev = make_event(t, WAITING, name, t_("question for you"))
                elif name in ("sleep", "wait"):
                    ev = make_event(t, RUNNING, name, t_("waiting for a process"))
                else:
                    ev = make_event(t, RUNNING, name, name.split("__")[-1])
            elif ptype == "custom_tool_call":
                if name == "apply_patch":
                    ev = _patch_event(t, p.get("input"), cwd)
                elif name == "exec":
                    ev = _exec_event(t, p.get("input"), cwd)
                else:
                    ev = make_event(t, RUNNING, name, name)
            elif ptype == "local_shell_call":
                act = p.get("action") if isinstance(p.get("action"), dict) else {}
                ev = _shell_event(t, act.get("command"), cwd, "local_shell")
            elif ptype in ("function_call_output", "custom_tool_call_output", "local_shell_call_output"):
                tev = pending.pop(str(p.get("call_id")), None)
                sess["last_t"] = t
                if tev is not None and tev["kind"] == TESTING:
                    res = outcome_of(_output_text(p.get("output")))
                    if res:
                        tev["result"] = res
                continue
            elif ptype == "message":
                role = p.get("role")
                if role == "assistant":
                    ev = make_event(t, "message")
                elif role == "user":
                    txt = json.dumps(p.get("content"))[:200]
                    if "environment_context" in txt or "user_instructions" in txt or "AGENTS.md" in txt:
                        continue
                    ev = make_event(t, "prompt")
            if ev is not None and ptype.endswith("_call") and p.get("call_id"):
                pending[str(p["call_id"])] = ev
        elif rtype == "event_msg":
            if ptype in ("task_started", "task_complete", "turn_aborted"):
                saw_task = True
                pending.clear()
            if ptype == "task_started":
                ev = make_event(t, "start")
            elif ptype == "task_complete":
                ev = make_event(t, "done")
            elif ptype == "turn_aborted":
                ev = make_event(t, "done", "", t_("interrupted"))
        if ev is None:
            continue
        sess["first_t"] = sess["first_t"] or t
        sess["last_t"] = t
        if ev["kind"] == "message" and events and events[-1]["kind"] == "message":
            events[-1] = ev
            continue
        events.append(ev)
    if not sess["session_id"]:
        m = re.search(r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})", path)
        sess["session_id"] = m.group(1) if m else path.rsplit("/", 1)[-1]
    last = events[-1]["kind"] if events else None
    # With task markers in the log, an interim message is not the end of the turn.
    sess["end_turn"] = last == "done" or (last == "message" and not saw_task)
    sess["turn_open"] = bool(events) and not sess["end_turn"]
    sess["open_tool"] = list(pending.values())[-1] if pending and sess["turn_open"] else None
    return sess
