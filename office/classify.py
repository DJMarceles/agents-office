"""Derive the activity from tool names and shell commands."""
from __future__ import annotations

import re

READING, CODING, TESTING, RUNNING, WAITING, IDLE = (
    "reading", "coding", "testing", "running", "waiting", "idle")

PRIORITY = {TESTING: 4, CODING: 3, RUNNING: 2, READING: 1}

CLAUDE_TOOLS = {
    "Read": READING, "Grep": READING, "Glob": READING, "LS": READING,
    "WebSearch": READING, "WebFetch": READING, "NotebookRead": READING,
    "Edit": CODING, "Write": CODING, "MultiEdit": CODING, "NotebookEdit": CODING,
    "AskUserQuestion": WAITING,
}

_TEST_RE = re.compile(
    r"(?:^|[\s;&|(/])(?:pytest|py\.test|ruff|mypy|jest|vitest|playwright|unittest|tox|pyright|eslint|"
    r"(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|lint|e2e)|go\s+test|cargo\s+test|make\s+(?:test|check))\b"
)
_READ_CMDS = {"cat", "rg", "grep", "ls", "head", "tail", "find", "wc", "less", "more", "tree",
              "stat", "file", "du", "bat", "fd", "nl", "pwd", "which", "jq"}
_CODE_CMDS = {"tee", "mv", "cp", "mkdir", "touch", "rm", "patch", "chmod", "ln", "apply_patch"}
_GIT_READ = {"log", "diff", "show", "status", "branch", "blame", "remote", "rev-parse", "ls-files"}
_SPLIT = re.compile(r"\s*(?:&&|\|\||;|\|)\s*")


def _classify_simple(part: str) -> str | None:
    words = part.strip().split()
    while words and ("=" in words[0] and not words[0].startswith("=")):
        words = words[1:]  # ENV=x prefixes
    if not words:
        return None
    w0 = words[0].rsplit("/", 1)[-1]
    redir = re.sub(r"\d*>&\d|\d*>\s*/dev/null|2>\S*", "", part)
    if w0 == "sed":
        return CODING if any(w.startswith("-i") for w in words[1:]) else READING
    if ">" in redir and w0 not in ("git",):
        return CODING
    if w0 in ("cd", "export", "set", "source", ".", "echo", "true", "sleep", "printf"):
        return None
    if w0 in _READ_CMDS:
        return READING
    if w0 in _CODE_CMDS:
        return CODING
    if w0 == "git":
        sub = words[1] if len(words) > 1 else ""
        return READING if sub in _GIT_READ else CODING if sub in ("commit", "add", "switch", "checkout", "merge", "rebase", "apply") else RUNNING
    return RUNNING


def classify_command(cmd: str | None) -> str:
    if not cmd:
        return RUNNING
    s = str(cmd)
    if "<<" in s:
        s = s.split("\n", 1)[0]  # heredoc contents do not count
    if _TEST_RE.search(s):
        return TESTING
    best, score = None, 0
    for part in _SPLIT.split(s):
        k = _classify_simple(part)
        if k and PRIORITY[k] > score:
            best, score = k, PRIORITY[k]
    return best or RUNNING


_FAIL_RE = re.compile(
    r"\b[1-9]\d* (?:failed|errors?)\b|(?-i:\bFAILED\b)|\bTraceback \(most recent|"
    r"(?:exit code|exited with code|Process exited with code)[: ]+[1-9]|\bFound [1-9]\d* errors?\b|npm ERR!",
    re.I,
)
_PASS_RE = re.compile(r"\b\d+ passed\b|All checks passed|\bSuccess: no issues\b|\bTests?:\s+\d+ passed|\bOK\b(?: \(|$)", re.M)


def outcome_of(text: str | None, is_error: bool = False) -> str | None:
    """'pass' / 'fail' / None — only the outcome, never the output itself."""
    t = text or ""
    if _FAIL_RE.search(t):
        return "fail"
    if _PASS_RE.search(t):
        return "pass"
    if is_error:
        return "fail"
    return None
