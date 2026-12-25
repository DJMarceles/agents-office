"""Normalised events: only time, kind, tool name and a redacted target."""
from __future__ import annotations

from datetime import datetime, timezone

from .i18n import t as t_

LABELS = {
    "reading": "Reads", "coding": "Edits", "testing": "Tests", "running": "Runs",
    "waiting": "Waiting for you", "prompt": "New task", "message": "Replied",
    "start": "Task started", "thinking": "Thinking", "done": "Task finished", "idle": "Idle",
}


def parse_ts(value) -> float | None:
    try:
        t = _seconds(value)
    except (ValueError, OverflowError):
        return None
    return t if t is not None and 0 <= t < LAST else None       # not a real time: treat it as missing


LAST = 253402214400     # 31 December 9999, the last day Python can write as a date


def _seconds(value) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value) / (1000.0 if value > 1e12 else 1.0)
    s = str(value).strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def iso(t: float | None) -> str | None:
    if t is None:
        return None
    return datetime.fromtimestamp(t, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def make_event(t, kind, tool="", target="", result=None, ref=None) -> dict:
    ev = {"t": t, "ts": iso(t), "kind": kind, "tool": tool or "", "target": target or "",
          "label": t_(LABELS.get(kind, kind))}
    if result:
        ev["result"] = result
    if ref:
        ev["_ref"] = ref  # internal: links tool call and result, stripped before sending
    return ev


def public_events(events, limit=None):
    out = []
    seq = events if limit is None else events[-limit:]
    for e in seq:
        out.append({k: v for k, v in e.items() if not k.startswith("_")})
    return out


TOOL_KINDS = ("reading", "coding", "testing", "running", "waiting")


def last_tool_event(events):
    for e in reversed(events):
        if e["kind"] in TOOL_KINDS:
            return e
    return None
