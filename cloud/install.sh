#!/bin/bash
# Puts the report hook in a cloud environment. This whole text is the setup script of that environment.
# Sends only the project name, session number (for the link) and kind of work. The key is deliberately not in here.
# Needs your own relay (cloud/relay.ts); there is no default address, so nothing can report to a stranger.
case "${OFFICE_URL:-}" in
  https://?*) ;;
  *) echo "Agents Office: not installed. Set OFFICE_URL to the https address of your own relay first; see docs/cloud.md." >&2; exit 1 ;;
esac
mkdir -p "$HOME/.claude/agents-office"
printf '%s\n' "$OFFICE_URL" > "$HOME/.claude/agents-office/url"
cat > "$HOME/.claude/agents-office/report.py" <<'PY'
#!/usr/bin/env python3
"""Claude Code hook for cloud sessions: tells your office what is happening.
Sends only the project name, the session number (for the link) and the kind of work (reading, editing, testing, running).
Never prompts, code, output, file names or commands. An error never holds up the session.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.request
EVENTS = {"SessionStart": "start", "UserPromptSubmit": "thinking", "PreToolUse": "tool", "PostToolUse": "thinking",
          "PostToolUseFailure": "thinking", "Stop": "done", "SubagentStop": "gone", "SessionEnd": "gone"}
READ, EDIT = {"Read", "Grep", "Glob", "WebSearch", "WebFetch"}, {"Edit", "Write", "MultiEdit", "NotebookEdit"}
WAIT = {"Agent", "Task", "Workflow"}   # waits for other agents: those count themselves
TEST = re.compile(r"\b(pytest|jest|vitest|playwright|mypy|ruff|tsc|eslint|unittest|cargo test|go test"
                  r"|(npm|pnpm|yarn|bun)( run)? (test|lint))\b")
def doing(tool: str, cmd: str) -> str:
    """Only the kind of work; the command or file itself never leaves this machine."""
    return "agents" if tool in WAIT else "reading" if tool in READ else "coding" if tool in EDIT else "testing" if TEST.search(cmd) else "running"
def project(cwd: str) -> str:
    try:
        home = os.path.realpath(os.path.expanduser("~"))
        if os.path.realpath(cwd) == home:
            return ""
        top = subprocess.run(["git", "-C", cwd, "rev-parse", "--show-toplevel"], capture_output=True, text=True, timeout=2).stdout.strip()
        if top and os.path.realpath(top) != home:   # a repository in the home folder, for settings, is not the project
            url = subprocess.run(["git", "-C", cwd, "remote", "get-url", "origin"], capture_output=True, text=True, timeout=2).stdout.strip()
            if url:
                return re.sub(r"\.git$", "", re.split(r"[/:]", url)[-1])
            cwd = top   # no remote repository: the main folder of the project, not the subfolder where the work happens to be
    except (OSError, subprocess.SubprocessError):
        pass
    name = os.path.basename((cwd or "").rstrip("/"))
    return "" if name in ("", "user", "root", "home", "workspace") else name
def report(h: dict):
    ev = h.get("hook_event_name")
    kind = EVENTS.get(ev)
    if ev == "Notification":
        kind = "waiting" if h.get("notification_type") in ("permission_prompt", "elicitation_dialog", "agent_needs_input") else None
    if not kind:
        return None
    inp = h.get("tool_input") if isinstance(h.get("tool_input"), dict) else {}
    tool = str(h.get("tool_name") or "") if kind == "tool" else ""
    if tool == "AskUserQuestion":
        kind = "waiting"
    sid = hashlib.sha256(str(h.get("session_id")).encode()).hexdigest()[:20]
    ref = os.environ.get("CLAUDE_CODE_REMOTE_SESSION_ID", "")
    return {"ref": "session_" + ref[4:] if re.fullmatch(r"cse_[A-Za-z0-9]{8,60}", ref) else "",
            "id": f"{sid}:{h.get('agent_id') or ''}", "source": "claude", "event": kind,
            "project": os.environ.get("OFFICE_PROJECT") or project(h.get("cwd") or os.getcwd()),
            "doing": doing(tool, str(inp.get("command") or "")) if kind == "tool" else ""}
def main():
    try:
        url = os.environ.get("OFFICE_URL") or open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "url")).read().strip()
        m = report(json.load(sys.stdin))
        if m:
            head = {"Content-Type": "application/json"}
            if os.environ.get("OFFICE_TOKEN"):  # a proxy may add the key by itself
                head["Authorization"] = "Bearer " + os.environ["OFFICE_TOKEN"]
            urllib.request.urlopen(urllib.request.Request(url.rstrip("/") + "/v1/report", json.dumps(m).encode(), head), timeout=3).read()
    except Exception:  # noqa: BLE001 - reporting is secondary, the work comes first
        pass
if __name__ == "__main__":
    main()
PY
python3 - <<'PY' || true
import json, os, sys
p = os.path.expanduser("~/.claude/settings.json")
try:
    s = json.load(open(p, encoding="utf-8"))
    if not isinstance(s, dict):
        raise ValueError
except FileNotFoundError:
    s = {}
except (OSError, ValueError):
    sys.exit("Agents Office: ~/.claude/settings.json cannot be read, so it was left alone and the hook is not active. Repair that file and run this again.")
cmd = "python3 " + os.path.expanduser("~/.claude/agents-office/report.py")
for ev in ("SessionStart UserPromptSubmit PreToolUse PostToolUse PostToolUseFailure"
           " Notification Stop SubagentStop SessionEnd").split():
    rules = s.setdefault("hooks", {}).setdefault(ev, [])
    if not any("agents-office/report.py" in json.dumps(r) for r in rules):
        h = {"type": "command", "command": cmd, "timeout": 5}
        if ev in ("PreToolUse", "PostToolUse", "PostToolUseFailure"):
            h["async"] = True
        rules.append({"hooks": [h]})
json.dump(s, open(p, "w"), indent=1)
PY
exit 0
