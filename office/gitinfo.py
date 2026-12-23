"""Git project folders: branch, number of changed files, last commit (subject + time)."""
from __future__ import annotations

import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from .redact import short

_cache: dict = {}
TTL = 10.0


def _git(path, *args):
    try:
        r = subprocess.run(["git", "--no-optional-locks", "-C", path, *args], capture_output=True, text=True, timeout=3)
        return r.stdout if r.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        return None


def find_root(path: str | None) -> str | None:
    """Project folder of a path. A git worktree counts towards the main folder of the same project."""
    p, home = path, os.path.expanduser("~")
    while p and p != "/" and p != home:  # a .git in the home folder must not merge all projects into one
        dot = os.path.join(p, ".git")
        if os.path.isdir(dot):
            return p
        if os.path.isfile(dot):
            return _main_of_worktree(dot) or p
        p = os.path.dirname(p)
    return None


def _main_of_worktree(dotgit: str) -> str | None:
    try:
        with open(dotgit, encoding="utf-8") as fh:
            target = fh.read(4096).partition("gitdir:")[2].strip()
    except (OSError, ValueError):
        return None
    main, sep, _ = target.partition("/.git/worktrees/")
    return main if sep and os.path.isdir(main) else None


def repo_info(path: str) -> dict | None:
    now = time.time()
    hit = _cache.get(path)
    if hit and now - hit[0] < TTL:
        return hit[1]
    info = None
    if os.path.exists(os.path.join(path, ".git")):
        branch = (_git(path, "symbolic-ref", "--short", "-q", "HEAD") or "").strip() or \
            (_git(path, "rev-parse", "--short", "HEAD") or "").strip() or None
        status = _git(path, "status", "--porcelain")
        dirty = len([ln for ln in (status or "").splitlines() if ln.strip()])
        log = (_git(path, "log", "-1", "--format=%s%x1f%ct") or "").strip()
        last = None
        if "\x1f" in log:
            subj, ct = log.split("\x1f", 1)
            try:
                last = {"subject": short(subj, 72), "t": float(ct)}
            except ValueError:
                last = None
        info = {"path": path, "branch": branch, "dirty": dirty, "last_commit": last}
    _cache[path] = (now, info)
    return info


def scan(project_dirs) -> list[dict]:
    """All repos in the project folders, with only their path and last movement."""
    repos = []
    seen = set()
    for base in project_dirs:
        if not os.path.isdir(base):
            continue
        cands = [base] if os.path.exists(os.path.join(base, ".git")) else []
        try:
            for name in sorted(os.listdir(base)):
                if name.startswith("."):
                    continue
                full = os.path.join(base, name)
                if os.path.isdir(full) and os.path.exists(os.path.join(full, ".git")):
                    cands.append(full)
        except OSError:
            continue
        for c in cands:
            if c in seen:
                continue
            seen.add(c)
            repos.append({"path": c, "t": _touched(c)})
    return repos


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
