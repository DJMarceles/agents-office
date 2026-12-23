"""Settings, in this order: defaults here, office.config.json (shared, in git), office.local.json (yours, never in git)."""
from __future__ import annotations

import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

DEFAULTS = {
    "company": "Agents Office",         # name on the building, the pages and the hours overview
    "accent": "#0D9488",
    "logo_file": "",                    # optional PNG, JPG, WebP or SVG
    "language": "en",
    "timezone": "",                     # empty = the time zone of your browser
    "currency": "EUR",
    "vat_percent": 0,
    "host": "127.0.0.1",
    "port": 8765,
    "claude_projects_dir": "~/.claude/projects",
    "codex_sessions_dir": "~/.codex/sessions",
    "project_dirs": ["~/Projects", "~/Developer", "~/Code"],
    "ignore_dirs": ["~/.claude-mem"],   # helper processes of plugins are not your agents
    "bots_dirs": [],
    "bots_file": "bots.json",
    "tail_bytes": 524288,
    "replay_tail_bytes": 2097152,
    "active_seconds": 90,
    "visible_hours": 24,
    "max_projects": 40,                 # the building draws at most this many rooms; what does not fit is shown as a number
    "studio_words": ["music", "muziek", "podcast", "song", "soundtrack"],   # projects with these words work in the music studio
    "max_agents_per_room": 4,
    "max_on_break": 14,
    "long_turn_seconds": 10800,
    "waiting_seconds": 900,
    "room_keep_seconds": 600,
    "sse_interval": 2,
    "replay_session_limit": 40,
    "claude_cli": False,
    "codex_cloud": False,
    "cloud": False,
    "cloud_file": "",
    "stats": False,
    "stats_file": "",
    "categories_file": "",
    "hours_dir": "",
    "categories": {},
    "iphone_widget": False,             # true = keep a small status file for the iPhone widget in your iCloud Drive (macOS)
    "widget_dir": "~/Library/Mobile Documents/iCloud~dk~simonbs~Scriptable/Documents/Agents Office",
}


def _expand(p: str) -> str:
    p = os.path.expandvars(os.path.expanduser(p))
    if not os.path.isabs(p):
        p = os.path.join(ROOT, p)
    return p


def ignored(cfg: dict, path: str | None) -> bool:
    return bool(path) and any(path == d or path.startswith(d.rstrip("/") + "/") for d in cfg.get("ignore_dirs") or ())


def helper_name(cfg: dict, path: str | None) -> str | None:
    """Name of the helper program this folder belongs to: "claude-mem" for everything under ~/.claude-mem."""
    own = [d.rstrip("/") for d in cfg.get("ignore_dirs") or () if ignored({"ignore_dirs": [d]}, path)]
    return os.path.basename(max(own, key=len)).lstrip(".") if own else None


def _read(path: str) -> dict:
    """A missing file is fine; a broken one is not: silently ignoring your settings would hide the mistake."""
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except ValueError as exc:
        raise SystemExit(f"{path} is not valid JSON: {exc}")
    if not isinstance(data, dict):
        raise SystemExit(f"{path} should contain one JSON object")
    return {k: v for k, v in data.items() if not k.startswith("_")}


def load_config(path: str | None = None, overrides: dict | None = None) -> dict:
    """With an explicit path only that file counts; office.local.json is only read next to the default settings."""
    path = path or os.environ.get("OFFICE_CONFIG")
    cfg = {**DEFAULTS, **(_read(path) if path else {**_read(os.path.join(ROOT, "office.config.json")), **_read(os.path.join(ROOT, "office.local.json"))})}
    if overrides:
        cfg.update(overrides)
    if os.environ.get("OFFICE_PORT"):
        try:
            cfg["port"] = int(os.environ["OFFICE_PORT"])
        except ValueError:
            pass
    for key in ("claude_projects_dir", "codex_sessions_dir", "bots_file", "cloud_file", "stats_file", "categories_file", "hours_dir", "logo_file", "widget_dir"):
        if cfg.get(key):
            cfg[key] = _expand(cfg[key])
    for key in ("project_dirs", "ignore_dirs", "bots_dirs"):
        cfg[key] = [_expand(p) for p in cfg.get(key) or []]
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(cfg["accent"])):
        cfg["accent"] = DEFAULTS["accent"]
    if not re.fullmatch(r"[A-Z]{3}", str(cfg["currency"])):
        cfg["currency"] = DEFAULTS["currency"]
    return cfg
