"""Redaction: everything that reaches the browser goes through this module first.

Rules:
- secrets (passwords in addresses, headers and flags, sk-…, ghp_…, xox…, Bearer, AKIA…, long hex/base64, KEY=value) are replaced;
- paths are reduced to a relative path (inside the project) or just the file name;
- commands are shortened to a short 'head' of at most 80 characters.
Prompt text, messages and tool output are never passed on.
"""
from __future__ import annotations

import os
import re

MASK = "•••"
MAX_CMD = 80

# (pattern, replacement): group 1 stays where that makes sense (e.g. "Bearer ")
_SECRET_PATTERNS = [
    (re.compile(r"(?i)\b((?:[a-z][a-z0-9+.\-]*):/{1,2})[^\s'\"/@]*:[^\s'\"]*@"), r"\1" + MASK + "@"),   # user:password@ in any kind of address
    (re.compile(r"(?i)\b((?:[a-z][a-z0-9+.\-]*)://)[^\s'\"/@]+@"), r"\1" + MASK + "@"),
    (re.compile(r"(?i)\b((?:proxy-)?authorization\s*:\s*)[^'\"\n]+"), r"\1" + MASK),
    (re.compile(r"(?i)\b((?:set-)?cookie\s*:\s*)[^'\"\n]+"), r"\1" + MASK),
    (re.compile(r"(?i)\b((?:x-[\w-]*(?:key|token|secret|auth|password)[\w-]*|private-token|job-token|api-?key|password)\s*:\s*)[^'\"\s]+"), r"\1" + MASK),
    (re.compile(r"(?i)\b(bearer|token|basic)(\s+)[A-Za-z0-9._~+/=\-]{8,}"), r"\1\2" + MASK),
    (re.compile(r"\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_\-]{8,}"), MASK),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{10,}"), MASK),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{10,}"), MASK),
    (re.compile(r"\bxox[abposr]-[A-Za-z0-9\-]{6,}"), MASK),
    (re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{12,}"), MASK),
    (re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}"), MASK),
    (re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}(?:\.[A-Za-z0-9_\-]+)?"), MASK),
    (re.compile(r"\b(?:glpat-|npm_|hf_|pypi-|whsec_|(?:sk|pk|rk)_(?:live|test)_|SG\.)[A-Za-z0-9_\-.]{8,}"), MASK),
    (re.compile(r"\b[0-9a-fA-F]{33,}\b"), MASK),
    (re.compile(r"(?<![A-Za-z0-9/._\-])[A-Za-z0-9+/_\-]{33,}={0,2}(?![A-Za-z0-9/._\-])"), None),
]


def _blob(m: re.Match) -> str:
    """Mask long base64/tokens, but leave ordinary paths (short segments) alone."""
    tok = m.group(0)
    if "/" in tok and all(len(seg) < 24 for seg in tok.split("/")):
        return tok
    if "/" not in tok and tok.replace("-", "").replace("_", "").isalpha() and tok.islower():
        return tok  # long but ordinary words, such as parts of file names
    return MASK
_ENV_ASSIGN = re.compile(r"\b([A-Za-z_][A-Za-z0-9_]{1,})=(\"[^\"]*\"|'[^']*'|\S+)")
_FLAG_SECRET = re.compile(
    r"(?i)(--?(?:[\w-]*[-_])?(?:password|passwd|pass|token|secret|api[-_]?key|key|auth)[= ]\s*)(\"[^\"]*\"|'[^']*'|\S+)"
)
_VALUE = r"(\"[^\"]*\"|'[^']*'|[^\s'\"]+)"
_COMMAND_SECRETS = [
    # curl -u name:password, also as -su or --user=
    re.compile(r"((?:^|\s)(?:-[a-zA-Z]*[uU]|--user|--proxy-user)[= ]?\s*)(\"[^\"]*:[^\"]*\"|'[^']*:[^']*'|[^\s:'\"]+:[^\s'\"]+)"),
    # -p is a password only for these programs; elsewhere it is a port or a folder
    re.compile(r"(\b(?:(?:docker|podman|nerdctl|helm|skopeo|oc|az)\b[^|;&]*?\blogin|sshpass|mysql\w*|mariadb[\w-]*|mongo\w*)\b[^|;&]*?\s-p\s*)" + _VALUE),
    re.compile(r"(\bredis-cli\b[^|;&]*?\s-a\s+)" + _VALUE),
]
_SECRETISH_KEY = re.compile(r"(?i)(key|token|secret|pass|pwd|auth|cred|cookie|session)")


def redact(text: str | None) -> str:
    """Replace everything that looks like a secret with •••."""
    if not text:
        return ""
    s = str(text)
    for pat, repl in _SECRET_PATTERNS:
        s = pat.sub(repl if repl is not None else _blob, s)

    def _env(m: re.Match) -> str:
        key = m.group(1)
        # mask ENV-style assignments (CAPITALS) or anything with a secret-like name
        if key.isupper() or _SECRETISH_KEY.search(key):
            return f"{key}={MASK}"
        return m.group(0)

    s = _ENV_ASSIGN.sub(_env, s)
    for pat in (_FLAG_SECRET, *_COMMAND_SECRETS):
        s = pat.sub(lambda m: m.group(1) + MASK, s)
    return s


def safe_path(path: str | None, cwd: str | None = None) -> str:
    """Return a relative path inside cwd, otherwise just the file name."""
    if not path:
        return ""
    p = str(path).strip().strip("'\"")
    if cwd and os.path.isabs(p):
        try:
            rel = os.path.relpath(p, cwd)
            if not rel.startswith(".."):
                return redact(_short_rel(rel))
        except ValueError:
            pass
    if os.path.isabs(p) or p.startswith("~"):
        return redact(os.path.basename(p.rstrip("/")) or p)
    return redact(_short_rel(p))


def _short_rel(rel: str) -> str:
    parts = [x for x in rel.split("/") if x and x != "."]
    if len(parts) > 3:
        parts = ["…"] + parts[-2:]
    return "/".join(parts) or "."


_URL = re.compile(r"(?i)\b([a-z][a-z0-9+.\-]*://)([^\s'\"/?#;|&)]+)[^\s'\";|)]*")
_ABS_PATH = re.compile(r"(?<![\w.])(?<!:/)(?!(?<=:)//)(?:~|/)[\w.\-@+%/]*[\w.\-@+%]")


def cmd_head(cmd, cwd: str | None = None, limit: int = MAX_CMD) -> str:
    """Short, redacted head of a shell command (first line, at most 80 characters)."""
    if cmd is None:
        return ""
    if isinstance(cmd, (list, tuple)):
        parts = [str(x) for x in cmd]
        if len(parts) >= 3 and parts[0].endswith(("bash", "sh", "zsh")) and parts[1] in ("-lc", "-c"):
            cmd = parts[2]
        else:
            cmd = " ".join(parts)
    s = str(cmd).replace("\\\n", " ")
    lines = [ln.strip() for ln in s.splitlines() if ln.strip()]
    s = lines[0] if lines else ""
    # never show heredoc contents
    s = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?.*$", r"<<\1 …", s)
    # secrets first: shortening a path or address can cut a password loose from what makes it recognisable
    s = redact(s)
    s = _URL.sub(r"\1\2/…", s)     # the rest of an address can be a secret by itself, such as a webhook
    s = _ABS_PATH.sub(lambda m: safe_path(m.group(0), cwd) if len(m.group(0)) > 1 else m.group(0), s)
    s = redact(s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(lines) > 1 and len(s) < limit - 2 and not s.endswith("…"):
        s += " …"
    if len(s) > limit:
        s = s[: limit - 1].rstrip() + "…"
    return s


def short(text: str | None, limit: int = 60) -> str:
    s = redact(text or "")
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= limit else s[: limit - 1] + "…"


def home_short(path: str | None) -> str:
    """Source file for the evidence panel: home folder shortened to ~."""
    if not path:
        return ""
    home = os.path.expanduser("~")
    p = str(path)
    if p.startswith(home + "/"):
        p = "~" + p[len(home):]
    return redact(p)
