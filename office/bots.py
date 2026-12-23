"""Optional bot team: only name + title; activity comes solely from real file mtimes."""
from __future__ import annotations

import json
import os


def _latest_mtime(folder: str, depth: int = 2) -> tuple[float | None, str | None]:
    best, best_name = None, None
    try:
        for root, dirs, files in os.walk(folder):
            if root[len(folder):].count(os.sep) >= depth:
                dirs[:] = []
            for f in files:
                try:
                    m = os.stat(os.path.join(root, f)).st_mtime
                except OSError:
                    continue
                if best is None or m > best:
                    best, best_name = m, f
    except OSError:
        pass
    return best, best_name


def load_bots(bots_dirs, bots_file) -> list[dict]:
    bots = []
    for base in bots_dirs or []:
        if not os.path.isdir(base):
            continue
        for bid in sorted(os.listdir(base)):
            folder = os.path.join(base, bid)
            prof = os.path.join(folder, "profile.json")
            if not os.path.isfile(prof):
                continue
            try:
                with open(prof, encoding="utf-8") as fh:
                    data = json.load(fh)
            except (OSError, ValueError):
                continue
            mt, fname = _latest_mtime(folder)
            bots.append({"id": bid[:12], "name": str(data.get("name") or "Bot")[:40],
                         "title": str(data.get("title") or "")[:40], "last_t": mt,
                         "evidence_file": fname, "folder": folder})
    if bots_file and os.path.isfile(bots_file):
        try:
            with open(bots_file, encoding="utf-8") as fh:
                data = json.load(fh)
            items = data.get("bots", data) if isinstance(data, dict) else data
            for i, b in enumerate(items or []):
                if isinstance(b, dict) and b.get("name"):
                    bots.append({"id": f"file-{i}", "name": str(b["name"])[:40], "title": str(b.get("title") or "")[:40],
                                 "last_t": None, "evidence_file": None, "folder": None})
        except (OSError, ValueError):
            pass
    return bots
