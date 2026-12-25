"""Read only the tail of (large) JSONL files, cached on mtime+size."""
from __future__ import annotations

import json
import os
import threading

_cache: dict = {}
_lock = threading.Lock()


def read_tail_lines(path: str, max_bytes: int) -> list[str]:
    with open(path, "rb") as fh:
        fh.seek(0, os.SEEK_END)
        size = fh.tell()
        start = max(0, size - max_bytes)
        fh.seek(start)
        data = fh.read()
    if start > 0:
        nl = data.find(b"\n")
        data = data[nl + 1 :] if nl >= 0 else b""
    return data.decode("utf-8", errors="replace").splitlines()


def read_first_line(path: str, limit: int = 1 << 20) -> list[str]:
    with open(path, "rb") as fh:
        line = fh.readline(limit)
    return [line.decode("utf-8", errors="replace")] if line.endswith(b"\n") else []


def iter_json(lines):
    for ln in lines:
        ln = ln.strip()
        if not ln or ln[0] != "{":
            continue
        try:
            obj = json.loads(ln)
        except (ValueError, RecursionError):
            continue
        if isinstance(obj, dict):
            yield obj


def cached_parse(path: str, max_bytes: int, parser, tag: str = ""):
    """Parse a file with `parser(records, path)`; cached on (path, mtime, size, limit)."""
    try:
        st = os.stat(path)
    except OSError:
        return None
    key = (path, max_bytes, tag)
    sig = (st.st_mtime_ns, st.st_size)
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] == sig:
            return hit[1]
    try:
        lines = read_tail_lines(path, max_bytes)
        if tag == "codex" and st.st_size > max_bytes:
            lines = read_first_line(path) + lines
        result = parser(iter_json(lines), path)
    except OSError:
        return None
    except Exception as exc:  # noqa: BLE001 - a log we do not understand may never empty the whole office
        print(f"Log skipped: {type(exc).__name__}", flush=True)
        result = None                              # remembered: read again only when the log changes
    if result is not None:
        for field in ("session_id", "cwd", "branch", "model", "parent_id"):
            if not isinstance(result.get(field, ""), str):
                result[field] = None
        result["truncated"] = st.st_size > max_bytes
        result["mtime"] = st.st_mtime
    with _lock:
        _cache[key] = (sig, result)
        if len(_cache) > 600:
            for k in list(_cache)[:200]:
                _cache.pop(k, None)
    return result


def clear_cache():
    with _lock:
        _cache.clear()
