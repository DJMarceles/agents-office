#!/usr/bin/env python3
"""Stops private data before it reaches git: keys, e-mail addresses, home folders, unknown web addresses, your own words.

    python3 tools/leakscan.py             every file git would include
    python3 tools/leakscan.py --staged    what you are about to commit (the pre-commit hook does this)
    python3 tools/leakscan.py --history   every version of every file, plus names and messages of all commits

Put names of clients, projects and people in .leakwords, one per line. That file stays out of git: the list itself would be the leak.
A deliberate exception goes in tools/leakscan-allow.txt as exact text. Standard library only.
"""
from __future__ import annotations

import hashlib
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALLOW_FILE = "tools/leakscan-allow.txt"
NEVER = re.compile(r"(^|/)(office\.local\.json|cloud\.json|bots\.json|\.leakwords|\.env(\..+)?)$|^data/")
KEYS = re.compile(
    r"\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_\-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bxox[abposr]-[A-Za-z0-9\-]{10,}"
    r"|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[0-9A-Za-z_\-]{30,}|\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY"
    r"|\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}")
MAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
MAIL_OK = re.compile(r"@(?:[\w.\-]+\.)?(?:example\.(?:com|org|net)|users\.noreply\.github\.com)$|^noreply@(?:anthropic|github)\.com$|^git@github\.com$", re.I)
HOME = re.compile(r"(?:/Users/|/home/|[A-Z]:\\+Users\\+)([A-Za-z0-9._\-]+)")
HOME_OK = {"you", "me", "user", "name", "example", "runner", "test", "x", "someone"}
URL = re.compile(r"\b(?:https?|wss?)://(?:[^\s/@\"'`<>]*@)?([A-Za-z0-9.\-]+)")
HOST_OK = re.compile(
    r"^(?:localhost|127\.0\.0\.1|(?:.+\.)?example(?:\.(?:com|org|net))?|x|github\.com|docs\.github\.com|www\.python\.org|www\.apple\.com|nodejs\.org|apps\.apple\.com|threejs\.org|(?:platform\.claude|developers\.openai)\.com|metr\.org|arxiv\.org"
    r"|claude\.ai|chatgpt\.com|grok\.com|(?:www\.)?meta\.ai|(?:docs|code)\.claude\.com|docs\.railway\.com|bun\.sh|bun\.com|www\.w3\.org|opensource\.org|git-scm\.com|modelcontextprotocol\.io)$", re.I)
SESSION = re.compile(r"claude\.ai/(?:code/|chat/|share/|project/)[A-Za-z0-9_/\-?=&]*[0-9A-Za-z]{16,}")
IMAGE = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico")


def git(*args: str) -> bytes:
    return subprocess.run(["git", "-C", ROOT, *args], capture_output=True, check=True).stdout


def lines_of(path: str) -> list[str]:
    try:
        with open(os.path.join(ROOT, path), encoding="utf-8") as fh:
            return [x.strip() for x in fh if x.strip() and not x.startswith("#")]
    except OSError:
        return []


def picture_note(data: bytes) -> str:
    """Pictures can carry an author, a place or a program name that you do not see."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        i = 8
        while i + 8 <= len(data):
            size, kind = int.from_bytes(data[i:i + 4], "big"), data[i + 4:i + 8]
            if kind in (b"tEXt", b"iTXt", b"zTXt", b"eXIf"):
                return kind.decode()
            i += size + 12
    elif data[:2] == b"\xff\xd8":
        return "Exif or XMP" if b"Exif\0" in data[:65536] or b"ns.adobe.com/xap" in data[:65536] else ""
    elif data[:4] == b"RIFF":
        return "Exif or XMP" if b"EXIF" in data or b"XMP " in data else ""
    return ""


def scan(name: str, data: bytes, allow: list[str], words: list[str]):
    """Yields (line number, what, piece of text). Keys are never repeated in full."""
    shown = name
    for a in allow:
        shown = shown.replace(a, " ")
    for w in words:
        if w.lower() in shown.lower():
            yield 0, "word from your own list in the file name", w
    if NEVER.search(name):
        yield 0, "this file must never be in git", ""
        return
    if hashlib.sha256(data).hexdigest() in allow:   # one exact file, such as a font
        return
    if name.lower().endswith(IMAGE):
        note = picture_note(data)
        if note:
            yield 0, "hidden information in a picture", note
        return
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        yield 0, "unknown kind of file, cannot be checked", ""
        return
    if name == ALLOW_FILE:
        return
    for n, line in enumerate(text.splitlines(), 1):
        for a in allow:
            line = line.replace(a, " ")
        for m in KEYS.finditer(line):
            yield n, "key or password", m[0][:6] + "…"
        for m in MAIL.finditer(line):
            if not MAIL_OK.search(m[0]):
                yield n, "e-mail address", m[0]
        for m in HOME.finditer(line):
            if m[1].lower() not in HOME_OK:
                yield n, "home folder", m[0]
        for m in URL.finditer(line):
            if not HOST_OK.match(m[1]):
                yield n, "unknown web address", m[1]
        for m in SESSION.finditer(line):
            yield n, "link to a conversation", m[0][:28] + "…"
        low = line.lower()
        for w in words:
            if w.lower() in low:
                yield n, "word from your own list", w


def sources(mode: str):
    if mode == "--history":
        seen = set()
        for row in git("rev-list", "--objects", "--all").decode("utf-8", "replace").splitlines():
            sha, _, name = row.partition(" ")
            if name and (sha, name) not in seen and git("cat-file", "-t", sha).strip() == b"blob":
                seen.add((sha, name))
                yield name, git("cat-file", "blob", sha), f" (version {sha[:8]})"
        yield "commits", git("log", "--all", "--format=%an <%ae>%n%cn <%ce>%n%B"), ""
    elif mode == "--staged":
        for name in git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z").decode().split("\0"):
            if name:
                yield name, git("show", ":" + name), ""
    else:
        for name in git("ls-files", "-co", "--exclude-standard", "-z").decode().split("\0"):
            if name and os.path.isfile(os.path.join(ROOT, name)):
                with open(os.path.join(ROOT, name), "rb") as fh:
                    yield name, fh.read(), ""


def main(argv: list[str]) -> int:
    mode = argv[0] if argv else ""
    if mode not in ("", "--staged", "--history"):
        print(__doc__)
        return 2
    allow, words = lines_of(ALLOW_FILE), lines_of(".leakwords")
    count = found = 0
    for name, data, note in sources(mode):
        count += 1
        for line, what, piece in scan(name, data, allow, words):
            found += 1
            print(f"{name}{':' + str(line) if line else ''}{note}: {what}{' · ' + piece if piece else ''}")
    own = f"{len(words)} own words" if words else "no .leakwords file, so names of clients and projects were not checked"
    print(f"{'LEAK' if found else 'Clean'}: {found} findings in {count} files ({own}).")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
