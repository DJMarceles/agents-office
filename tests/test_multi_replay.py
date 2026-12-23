"""Several sessions at once (mode=parallel) and the real timeline (mode=timeline)."""
import json
import os
import urllib.error
import urllib.request

import pytest

from conftest import PRIVATE_MARKERS
from office.config import load_config
from office.events import parse_ts
from office.replay import _gap_squash, load_parallel, load_timeline, select_parallel
from office.tail import clear_cache
from server import serve_in_thread

REQUIRED = ["agent_id", "agent_name", "role", "provider", "project", "session_id", "source_file",
            "real_timestamp", "replay_offset_s", "state", "label", "branch", "tool", "file"]
STATES = {"reading", "coding", "testing", "running", "waiting", "idle"}
FIX_END = parse_ts("2026-12-20T10:01:20Z")


def _no_private(obj):
    blob = json.dumps(obj, ensure_ascii=False)
    for m in PRIVATE_MARKERS:
        assert m not in blob, m
    assert "/work/demo/src" not in blob  # absolute paths are never passed on


def _claude_session(path, cwd, sid, times, secret="SECRET TASK"):
    """Small Claude log: one prompt, then Read/Edit/Bash at the given times."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tools = [("Read", {"file_path": f"{cwd}/src/a.py"}), ("Edit", {"file_path": f"{cwd}/src/b.py"}),
             ("Bash", {"command": "pytest -q"}), ("Grep", {"pattern": "x", "path": f"{cwd}/src"})]
    recs = [{"type": "user", "cwd": cwd, "sessionId": sid, "timestamp": times[0], "message": {"role": "user", "content": secret}}]
    for i, ts in enumerate(times[1:]):
        name, inp = tools[i % len(tools)]
        recs.append({"type": "assistant", "cwd": cwd, "sessionId": sid, "timestamp": ts, "message": {
            "role": "assistant", "content": [{"type": "tool_use", "id": f"t{i}", "name": name, "input": inp}]}})
    with open(path, "w") as fh:
        fh.write("\n".join(json.dumps(r) for r in recs) + "\n")


@pytest.fixture
def gap_cfg(tmp_path, cfg):
    """Fixtures plus one more Claude session in another project with long pauses."""
    root = tmp_path / "claude"
    root.mkdir()
    os.symlink(os.path.join(cfg["claude_projects_dir"], "-work-demo"), root / "-work-demo")
    _claude_session(str(root / "-work-blog" / "99999999-0000-0000-0000-000000000001.jsonl"), "/work/blog",
                    "99999999-0000-0000-0000-000000000001",
                    ["2026-12-20T11:00:00Z", "2026-12-20T11:00:04Z", "2026-12-20T11:30:00Z",
                     "2026-12-20T11:30:05Z", "2026-12-20T13:00:00Z", "2026-12-20T13:00:01Z"])
    clear_cache()
    return dict(cfg, claude_projects_dir=str(root))


# ---------------------------------------------------------------------------- parallel
def test_parallel_merges_all_sessions_from_t0(cfg):
    data = load_parallel(cfg)
    assert data["mode"] == "parallel"
    parts = data["participants"]
    assert {p["provider"] for p in parts} == {"claude", "codex"}
    assert {p["project"] for p in parts} == {"demo", "shop"}
    for p in parts:
        assert p["source_file"] and p["session_id"] and p["real_start"] and p["real_end"] and p["room"]
        assert p["real_start"] <= p["real_end"]
    assert {r["id"] for r in data["rooms"]} == {p["room"] for p in parts}
    evs = data["events"]
    assert evs and all(all(k in e for k in REQUIRED) for e in evs)
    assert all(e["state"] in STATES for e in evs)
    offs = [e["replay_offset_s"] for e in evs]
    assert offs == sorted(offs)
    # everyone starts at t=0
    for p in parts:
        mine = [e for e in evs if e["agent_id"] == p["agent_id"]]
        assert mine[0]["replay_offset_s"] == 0
        assert len(mine) == p["events"]
        assert [e["t"] for e in mine] == sorted(e["t"] for e in mine)  # its own log in the real order
        assert all(e["source_file"] == p["source_file"] and e["session_id"] == p["session_id"] for e in mine)
    assert data["duration_s"] >= max(offs)
    # files: relative path, never absolute
    edit = next(e for e in evs if e["tool"] == "Edit")
    assert edit["file"] == "src/auth/login.py" and edit["state"] == "coding"
    assert any(e["state"] == "testing" and e.get("result") in ("pass", "fail") for e in evs)
    _no_private(data)
    assert all(not k.startswith("_") for e in evs for k in e)


def test_parallel_compresses_long_gaps_within_session(gap_cfg):
    data = load_parallel(gap_cfg)
    blog = next(p for p in data["participants"] if p["project"] == "blog")
    mine = [e for e in data["events"] if e["agent_id"] == blog["agent_id"]]
    steps = [b["replay_offset_s"] - a["replay_offset_s"] for a, b in zip(mine, mine[1:])]
    real = [b["t"] - a["t"] for a, b in zip(mine, mine[1:])]
    for s, r in zip(steps, real):
        if r > 12:
            assert 1.5 <= s <= 2.0, (r, s)
        else:
            assert s == pytest.approx(max(0.3, r), abs=1e-3)
    assert blog["replay_end_s"] < 20  # 2 hours of real time become seconds of playback
    assert len({p["room"] for p in data["participants"]}) == 3
    _no_private(data)


def test_gap_squash_bounds():
    assert _gap_squash(5, 12, 1.5, 2) == 5
    assert _gap_squash(13, 12, 1.5, 2) == pytest.approx(1.5, abs=0.02)
    assert _gap_squash(100000, 12, 1.5, 2) == 2.0


def _cand(i, prov, pid, tools):
    return {"f": {"source": prov}, "sess": {"last_t": 1000 - i}, "pid": pid, "tools": tools, "uid": f"u{i}"}


def test_parallel_selection_prefers_variety():
    cands = [_cand(i, "codex", "p-big", 90 - i) for i in range(10)]
    cands += [_cand(20, "claude", "p-big", 40), _cand(21, "claude", "p-small", 5), _cand(22, "codex", "p-tiny", 4)]
    chosen = select_parallel(cands, max_sessions=8, max_rooms=5)
    assert len(chosen) == 8
    assert {c["pid"] for c in chosen} == {"p-big", "p-small", "p-tiny"}  # small projects take part too
    provs = [c["f"]["source"] for c in chosen]
    assert "claude" in provs and "codex" in provs
    assert len({c["uid"] for c in chosen}) == 8


# ---------------------------------------------------------------------------- timeline
def test_timeline_is_chronological_and_compressed(cfg):
    data = load_timeline(cfg, hours=168, now=FIX_END + 3600)
    assert data["mode"] == "timeline"
    evs = data["events"]
    assert evs and all(all(k in e for k in REQUIRED) for e in evs)
    ts = [e["t"] for e in evs]
    assert ts == sorted(ts)  # real order across sessions
    offs = [e["replay_offset_s"] for e in evs]
    assert offs[0] == 0 and offs == sorted(offs)
    for a, b in zip(evs, evs[1:]):
        gap, step = b["t"] - a["t"], b["replay_offset_s"] - a["replay_offset_s"]
        if gap > 15:
            assert step == pytest.approx(2.0, abs=0.01)
        else:
            assert step <= max(gap, 0.3) + 1e-6
    # codex (09:00) plays before claude (10:00), with a shortened pause of about 1 hour
    first_claude = next(i for i, e in enumerate(evs) if e["provider"] == "claude")
    assert all(e["provider"] == "codex" for e in evs[:first_claude])
    assert data["duration_s"] < 120
    assert {p["provider"] for p in data["participants"]} == {"claude", "codex"}
    assert data["range_start"] < data["range_end"]
    _no_private(data)


def test_timeline_window_and_caps(cfg):
    assert load_timeline(cfg, hours=168, now=FIX_END + 30 * 86400)["events"] == []
    capped = load_timeline(cfg, hours=168, now=FIX_END + 60, max_events=5)
    assert len(capped["events"]) == 5
    assert capped["events"][-1]["real_timestamp"] == "2026-12-20T10:01:20Z"  # the last events
    one = load_timeline(cfg, hours=168, now=FIX_END + 60, max_sessions=1)
    assert len(one["participants"]) == 1 and one["participants"][0]["provider"] == "claude"


# ---------------------------------------------------------------------------- API
@pytest.fixture
def base(cfg):
    srv, _t = serve_in_thread(cfg, port=0)
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def _get(url):
    with urllib.request.urlopen(url, timeout=5) as r:
        return json.loads(r.read())


def test_api_parallel_and_timeline(base):
    par = _get(base + "/api/replay?mode=parallel")
    assert par["mode"] == "parallel" and len(par["participants"]) == 2 and par["duration_s"] > 0
    tl = _get(base + "/api/replay?mode=timeline&hours=876000")
    assert tl["mode"] == "timeline" and tl["events"]
    tl2 = _get(base + "/api/replay?mode=timeline&hours=abc")
    assert tl2["hours"] == 168
    with pytest.raises(urllib.error.HTTPError) as e:
        _get(base + "/api/replay?mode=bogus")
    assert e.value.code == 400
    # a single session keeps working as before
    sess = _get(base + "/api/replay/sessions")
    one = _get(base + "/api/replay?session=" + sess["recommended"])
    assert one["id"] == sess["recommended"] and "events" in one
    _no_private([par, tl])
