"""Real replay of recorded sessions: one session, all recent sessions at once (parallel) or the real timeline."""
from __future__ import annotations

import math
import time

from .config import ignored
from .events import TOOL_KINDS, iso, public_events
from .i18n import t as t_
from .redact import home_short
from .state import ROLE, ROLE_NAME, is_studio, main_files, parse_file, project_id, project_key, project_name, session_uid
from . import gitinfo


def list_sessions(cfg) -> dict:
    limit = int(cfg.get("replay_session_limit", 40))
    max_bytes = int(cfg.get("replay_tail_bytes", 2097152))
    out = []
    for f in main_files(cfg):
        if len(out) >= limit:
            break
        sess = parse_file(f, max_bytes)
        if not sess or not sess["events"] or ignored(cfg, sess.get("cwd")):
            continue
        tools = sum(1 for e in sess["events"] if e["kind"] in TOOL_KINDS)
        if tools == 0:
            continue
        pkey = project_key(sess.get("cwd"))
        out.append({
            "id": session_uid(f["source"], f["path"]), "source": f["source"],
            "session_id": sess["session_id"], "project": project_name(pkey) if pkey else t_("unknown"),
            "branch": sess.get("branch"), "start": iso(sess["first_t"]), "end": iso(sess["last_t"]),
            "start_t": sess["first_t"], "end_t": sess["last_t"],
            "events": len(sess["events"]), "tool_events": tools, "file": home_short(f["path"]),
            "truncated": sess.get("truncated", False),
        })
    out.sort(key=lambda s: s["end_t"] or 0, reverse=True)
    return {"sessions": out, "recommended": recommend(out)}


def recommend(sessions) -> str | None:
    """Richest recent session: most tool events among the 10 most recent (with 5 events or more)."""
    recent = [s for s in sessions[:10] if s["tool_events"] >= 5] or sessions[:10]
    if not recent:
        return None
    return max(recent, key=lambda s: s["tool_events"])["id"]


def load_replay(cfg, sid: str) -> dict | None:
    max_bytes = int(cfg.get("replay_tail_bytes", 2097152))
    for f in main_files(cfg):
        if session_uid(f["source"], f["path"]) != sid:
            continue
        sess = parse_file(f, max_bytes)
        if not sess or ignored(cfg, sess.get("cwd")):
            return None
        pkey = project_key(sess.get("cwd"))
        repo = gitinfo.repo_info(pkey) if pkey else None
        return {
            "id": sid, "source": f["source"], "session_id": sess["session_id"],
            "project": project_name(pkey) if pkey else t_("unknown"),
            "branch": sess.get("branch") or (repo or {}).get("branch"),
            "file": home_short(f["path"]), "start": iso(sess["first_t"]), "end": iso(sess["last_t"]),
            "truncated": sess.get("truncated", False),
            "events": public_events(sess["events"]),
        }
    return None


# ---------------------------------------------------------------------------- replay of several sessions
#
# Both modes deliver the same format: one sorted list of events in which every event says which
# agent/session/source it comes from, plus `replay_offset_s` (playback time in seconds from t=0 at 1x).
# Everything comes from the same parsers + redaction as the rest; nothing is invented or added.


FILE_TOOLS = {"Read", "Edit", "Write", "MultiEdit", "NotebookEdit", "NotebookRead", "apply_patch"}
STATE_OF = {"reading": "reading", "coding": "coding", "testing": "testing", "running": "running",
            "waiting": "waiting", "done": "idle", "prompt": "idle", "message": "idle", "start": "idle"}
ROOM_CAP = 3          # max agents per room (= number of desks); larger projects get a second room
MIN_STEP = 0.3        # events at (almost) the same time are still visible one after the other
PROVIDER_NAME = {"claude": "Claude", "codex": "Codex"}


def _gap_squash(gap: float, limit: float, lo: float, hi: float) -> float:
    """Gaps > limit become lo..hi seconds (slightly longer the longer the real gap was)."""
    if gap <= limit:
        return gap
    return round(lo + (hi - lo) * min(1.0, math.log10(gap / limit) / 2.0), 3)


def _candidates(cfg, since: float | None = None, limit: int | None = None) -> list[dict]:
    """Recent sessions with at least one tool event, newest first."""
    limit = int(limit or cfg.get("replay_session_limit", 40))
    max_bytes = int(cfg.get("replay_tail_bytes", 2097152))
    out = []
    for f in main_files(cfg):
        if len(out) >= limit:
            break
        if since is not None and f["mtime"] < since:
            break  # files are sorted by mtime; older ones cannot fall inside the window
        sess = parse_file(f, max_bytes)
        if not sess or not sess["events"] or ignored(cfg, sess.get("cwd")):
            continue
        tools = sum(1 for e in sess["events"] if e["kind"] in TOOL_KINDS)
        if tools == 0:
            continue
        pkey = project_key(sess.get("cwd"))
        out.append({"f": f, "sess": sess, "pkey": pkey, "tools": tools,
                    "uid": session_uid(f["source"], f["path"]),
                    "project": project_name(pkey) if pkey else t_("unknown"),
                    "pid": project_id(pkey) if pkey else "p-unknown"})
    out.sort(key=lambda c: c["sess"]["last_t"] or 0, reverse=True)
    return out


def _assign_rooms(chosen: list[dict]) -> list[dict]:
    """Rooms per project; more than ROOM_CAP agents means an extra room 'project · 2'."""
    rooms, by_pid = [], {}
    for c in chosen:
        lst = by_pid.setdefault(c["pid"], [])
        wing = len(lst) // ROOM_CAP
        lst.append(c)
        rid = c["pid"] + (f"-{wing + 1}" if wing else "")
        c["room"] = rid
        if not any(r["id"] == rid for r in rooms):
            repo = gitinfo.repo_info(c["pkey"]) if c["pkey"] else None
            rooms.append({
                "id": rid, "project_id": c["pid"], "name": c["project"] + (f" · {wing + 1}" if wing else ""),
                "project": c["project"], "path": home_short(c["pkey"]) if c["pkey"] else "",
                "branch": (repo or {}).get("branch") or c["sess"].get("branch"),
                "dirty": (repo or {}).get("dirty"), "last_commit": (repo or {}).get("last_commit"),
                "last_activity": None, "agents": 0, "studio": bool(c["pkey"] and is_studio(c["pkey"])),
            })
        room = next(r for r in rooms if r["id"] == rid)
        room["agents"] += 1
        room["last_activity"] = max(room["last_activity"] or 0, c["sess"]["last_t"] or 0)
    return rooms


def _rooms_needed(chosen) -> int:
    per = {}
    for c in chosen:
        per[c["pid"]] = per.get(c["pid"], 0) + 1
    return sum(math.ceil(n / ROOM_CAP) for n in per.values())


def _participant(c) -> dict:
    s, f = c["sess"], c["f"]
    prov = f["source"]
    return {
        "agent_id": "rp-" + c["uid"], "session_uid": c["uid"],
        "agent_name": f"{PROVIDER_NAME[prov]} · {c['project']}",
        "provider": prov, "role": ROLE[prov], "role_name": ROLE_NAME[ROLE[prov]],
        "project": c["project"], "project_id": c["pid"], "room": c.get("room"),
        "branch": s.get("branch"), "session_id": s["session_id"], "source_file": home_short(f["path"]),
        "truncated": s.get("truncated", False),
        "real_start": iso(s["first_t"]), "real_end": iso(s["last_t"]),
        "start_t": s["first_t"], "end_t": s["last_t"],
        "events": 0, "tool_events": c["tools"],
    }


def _event(e, p, offset: float) -> dict:
    """One normalised replay event (only fields that already went through redaction)."""
    out = {
        "agent_id": p["agent_id"], "agent_name": p["agent_name"], "role": p["role"], "provider": p["provider"],
        "project": p["project"], "room": p["room"], "session_id": p["session_id"], "source_file": p["source_file"],
        "real_timestamp": e["ts"], "t": e["t"], "replay_offset_s": round(offset, 3),
        "state": STATE_OF.get(e["kind"], "idle"), "kind": e["kind"], "label": e["label"],
        "branch": p["branch"], "tool": e["tool"] or "", "target": e["target"] or "",
        "file": e["target"] if e["tool"] in FILE_TOOLS and e["target"] else None,
    }
    if e.get("result"):
        out["result"] = e["result"]
    return out


def select_parallel(cands: list[dict], max_sessions: int = 8, max_rooms: int = 5) -> list[dict]:
    """Richest recent sessions, with a preference for variety: both providers and as many projects as possible."""
    pool = [c for c in cands[:40] if c["tools"] >= 3] or cands[:40]
    rich = sorted(pool, key=lambda c: (c["tools"], c["sess"]["last_t"] or 0), reverse=True)
    chosen: list[dict] = []

    def take(c):
        if c in chosen or len(chosen) >= max_sessions:
            return False
        if _rooms_needed(chosen + [c]) > max_rooms:
            return False
        chosen.append(c)
        return True

    # 1) best session of each provider
    for prov in ("claude", "codex"):
        best = next((c for c in rich if c["f"]["source"] == prov), None)
        if best:
            take(best)
    # 2) for every project not represented yet, its richest session
    for c in rich:
        if c["pid"] not in {x["pid"] for x in chosen}:
            take(c)
    # 3) fill up by richness, alternating providers so both stay well represented
    rest = [c for c in rich if c not in chosen]
    while rest and len(chosen) < max_sessions:
        counts = {p: sum(1 for x in chosen if x["f"]["source"] == p) for p in ("claude", "codex")}
        want = min(counts, key=counts.get)
        pick = next((c for c in rest if c["f"]["source"] == want), rest[0])
        rest.remove(pick)
        take(pick)
    return chosen


def load_parallel(cfg, max_sessions: int | None = None) -> dict:
    """All chosen sessions start together at t=0; every agent plays back its own real log."""
    max_sessions = int(max_sessions or cfg.get("parallel_sessions", 8))
    per_session = int(cfg.get("parallel_events_per_session", 160))
    chosen = select_parallel(_candidates(cfg), max_sessions, int(cfg.get("parallel_max_rooms", 5)))
    # stable order: grouped by project, richest first
    chosen.sort(key=lambda c: (c["pid"], -c["tools"]))
    rooms = _assign_rooms(chosen)
    participants, events = [], []
    for c in chosen:
        p = _participant(c)
        evs = c["sess"]["events"][-per_session:]
        off, prev = 0.0, None
        for e in evs:
            if prev is not None:
                off += max(MIN_STEP, _gap_squash(e["t"] - prev, 12.0, 1.5, 2.0))
            prev = e["t"]
            events.append(_event(e, p, off))
        p["events"] = len(evs)
        p["replay_start_s"], p["replay_end_s"] = 0.0, round(off, 3)
        if evs:
            p["real_start"], p["start_t"] = evs[0]["ts"], evs[0]["t"]
        participants.append(p)
    events.sort(key=lambda e: (e["replay_offset_s"], e["t"], e["agent_id"]))
    duration = max((p["replay_end_s"] for p in participants), default=0.0) + 2.0
    return {"mode": "parallel", "participants": participants, "rooms": rooms, "events": events,
            "duration_s": round(duration, 3), "generated_at": iso(time.time()),
            "note": t_("Every agent plays back its own real log at the same time; gaps over 12 s are shortened to about 1.5 to 2 s.")}


def load_timeline(cfg, hours: float = 168, max_events: int | None = None, max_sessions: int | None = None,
                  now: float | None = None) -> dict:
    """Real chronological order across sessions (last `hours` hours)."""
    now = now or time.time()
    since = now - float(hours) * 3600
    max_events = int(max_events or cfg.get("timeline_events", 400))
    max_sessions = int(max_sessions or cfg.get("timeline_sessions", 12))
    max_rooms = int(cfg.get("timeline_max_rooms", 6))
    cands = [c for c in _candidates(cfg, since=since, limit=200) if (c["sess"]["last_t"] or 0) >= since]
    flat = []
    for c in cands:
        for e in c["sess"]["events"]:
            if since <= e["t"] <= now:
                flat.append((e["t"], c, e))
    flat.sort(key=lambda x: x[0], reverse=True)
    chosen: list[dict] = []
    picked = []
    for t, c, e in flat:  # newest first: the last N events across at most M sessions
        if len(picked) >= max_events:
            break
        if c not in chosen:
            if len(chosen) >= max_sessions or _rooms_needed(chosen + [c]) > max_rooms:
                continue
            chosen.append(c)
        picked.append((t, c, e))
    picked.reverse()
    chosen.sort(key=lambda c: (c["pid"], c["sess"]["first_t"] or 0))
    rooms = _assign_rooms(chosen)
    parts = {c["uid"]: _participant(c) for c in chosen}
    events, off, prev, last_agent = [], 0.0, None, None
    for t, c, e in picked:
        p = parts[c["uid"]]
        if prev is not None:
            step = _gap_squash(t - prev, 15.0, 2.0, 2.0)
            if p["agent_id"] == last_agent:
                step = max(MIN_STEP, step)
            off += step
        prev, last_agent = t, p["agent_id"]
        events.append(_event(e, p, off))
        if not p["events"]:
            p["real_start"], p["start_t"], p["replay_start_s"] = e["ts"], t, round(off, 3)
        p["events"] += 1
        p["real_end"], p["end_t"], p["replay_end_s"] = e["ts"], t, round(off, 3)
    participants = sorted(parts.values(), key=lambda p: p.get("replay_start_s", 0))
    return {"mode": "timeline", "hours": float(hours), "participants": participants, "rooms": rooms,
            "events": events, "duration_s": round(off + 2.0, 3), "generated_at": iso(now),
            "range_start": events[0]["real_timestamp"] if events else None,
            "range_end": events[-1]["real_timestamp"] if events else None,
            "note": t_("Real order across sessions; gaps over 15 s are shortened to about 2 s.")}
