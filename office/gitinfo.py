"""Git project folders: branch, number of changed files, last commit (subject + time)."""
from __future__ import annotations

import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from . import patience
from .redact import short

_cache: dict = {}
TTL = 10.0
PENDING = object()          # the folder has not answered yet; something else than "no project folder"


_refused: dict = {}         # folder -> since when we may not read its .git file, and the folder that has to do until then
REFUSED_S = 86400


class NotYet(Exception):
    """The folder does not answer yet, so it is not known which project it belongs to."""


# A project folder that someone sent you can bring its own .git/config, and git runs programs named in there.
# The office looks at folders you never opened, so it switches all of that off.
_SAFE = ("-c", "core.fsmonitor=", "-c", "core.hooksPath=/dev/null", "-c", "log.showSignature=false")
_ENV = {"GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": "none", "GIT_TERMINAL_PROMPT": "0"}   # never fetch missing objects


def run_git(path, *args, timeout=3, ok=(0,)) -> str | None:
    """The only way the office starts git in your folders."""
    try:
        r = subprocess.run(["git", "--no-optional-locks", *_SAFE, "-C", path, *args], capture_output=True, text=True,
                           timeout=timeout, env={**os.environ, **_ENV})
        return r.stdout if r.returncode in ok else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _own_filters(path) -> bool:
    """Does the project itself (not you, in your global settings) name programs that git would run on changed files?"""
    out = run_git(path, "config", "--show-scope", "--includes", "--name-only", "--get-regexp", r"^filter\..*\.(clean|process)$", ok=(0, 1))
    return out is None or any(ln.split("\t")[0] not in ("system", "global") for ln in out.splitlines() if ln.strip())


def find_root(path: str | None, sure: bool = False) -> str | None:
    """Project folder of a path. A git worktree counts towards the main folder of the same project.
    sure: raise NotYet if the folder does not answer, for whoever writes the answer down for good."""
    root = patience.ask("root", path, _find_root, PENDING) if path else None
    if root is not PENDING:
        return root
    since, guess = _refused.get(path, (None, None))
    if sure and (since is None or time.monotonic() - since < REFUSED_S):    # refused for a day: better under the worktree than lost
        raise NotYet
    return guess


def is_repo(path: str) -> bool:
    return patience.ask("is_repo", path, lambda p: bool(patience.kind(os.path.join(p, ".git"))), False)


def _find_root(path: str) -> str | None:
    p, home = path, os.path.expanduser("~")
    while p and p != "/" and p != home:  # a .git in the home folder must not merge all projects into one
        dot = os.path.join(p, ".git")
        what = patience.kind(dot)
        if what == "dir":
            return p
        if what == "file":
            try:
                main = _main_of_worktree(dot)
            except PermissionError:       # it is there, so it does belong to a project: that is not an answer yet
                _refused.setdefault(path, (time.monotonic(), p))
                raise
            _refused.pop(path, None)
            return main or p
        p = os.path.dirname(p)
    return None


def _main_of_worktree(dotgit: str) -> str | None:
    try:
        with open(dotgit, encoding="utf-8") as fh:
            target = fh.read(4096).partition("gitdir:")[2].strip()
    except (FileNotFoundError, ValueError):
        return None
    main, sep, _ = target.partition("/.git/worktrees/")
    return main if sep and patience.kind(main) == "dir" else None


def repo_info(path: str) -> dict | None:
    hit = _cache.get(path)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    return patience.ask("repo", path, _repo_info, slow=20)      # up to six git commands of at most 3 seconds


def _repo_info(path: str) -> dict | None:
    info = None
    if patience.kind(os.path.join(path, ".git")):
        branch = (run_git(path, "symbolic-ref", "--short", "-q", "HEAD") or "").strip() or \
            (run_git(path, "rev-parse", "--short", "HEAD") or "").strip() or None
        status = None if _own_filters(path) else run_git(path, "status", "--porcelain", "--ignore-submodules=all")
        dirty = None if status is None else len([ln for ln in status.splitlines() if ln.strip()])
        log = (run_git(path, "log", "-1", "--format=%s%x1f%ct") or "").strip()
        last = None
        if "\x1f" in log:
            subj, ct = log.split("\x1f", 1)
            try:
                last = {"subject": short(subj, 72), "t": float(ct)}
            except ValueError:
                last = None
        info = {"path": path, "branch": branch, "dirty": dirty, "last_commit": last}
    _cache[path] = (time.time(), info)
    return info


def scan(project_dirs) -> list[dict]:
    """All repos in the project folders, with only their path and last movement."""
    repos = []
    seen = set()
    for base in project_dirs:
        for c, t in patience.ask("scan", base, _scan, ()):
            if c in seen:
                continue
            seen.add(c)
            repos.append({"path": c, "t": t})
    return repos


def _scan(base: str) -> list:
    try:
        names = sorted(os.listdir(base))
    except (FileNotFoundError, NotADirectoryError):
        return []            # any other error, such as no permission, goes to patience: that keeps what we knew
    cands = [base] if os.path.exists(os.path.join(base, ".git")) else []
    for name in names:
        full = os.path.join(base, name)
        if not name.startswith(".") and os.path.isdir(full) and os.path.exists(os.path.join(full, ".git")):
            cands.append(full)
    return [(c, _touched(c)) for c in cands]


def _touched(path: str) -> float:
    """Last git movement without starting git (cheap, even with a hundred projects)."""
    for rel in ("logs/HEAD", "HEAD"):
        try:
            return os.stat(os.path.join(path, ".git", rel)).st_mtime
        except OSError:
            continue
    return 0.0


def repo_infos(paths) -> dict:
    """repo_info for several folders at once; one slow repo does not hold up the rest."""
    paths = list(paths)
    if not paths:
        return {}
    with ThreadPoolExecutor(max_workers=min(8, len(paths))) as pool:
        return dict(zip(paths, pool.map(repo_info, paths)))
