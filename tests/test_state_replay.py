import json
import os
import time

from conftest import PRIVATE_MARKERS
from office.events import parse_ts
from office.replay import list_sessions, load_replay
from office.state import build_state, session_status


def test_state_has_agents_rooms_and_bots(cfg):
    st = build_state(cfg)
    kinds = sorted(a["kind"] for a in st["agents"])
    assert kinds == ["claude", "codex"]
    names = sorted(r["name"] for r in st["rooms"])
    assert names == ["demo", "shop"]
    # Old fixtures: nobody is active now
    assert all(a["status"] == "idle" for a in st["agents"])
    bots = st["bots"]
    assert [b["name"] for b in bots][0] == "Grok Bot" and bots[0]["role"] == "director"
    assert bots[1]["role"] == "specialist"
    blob = json.dumps(st)
    for m in PRIVATE_MARKERS:
        assert m not in blob


def test_bot_activity_only_from_real_mtime(cfg):
    st = build_state(cfg, now=time.time() + 3600 * 24 * 365)
    assert all(b["status"] == "idle" for b in st["bots"])


def test_status_rules():
    t0 = parse_ts("2026-12-20T10:00:00Z")
    sess = {"source": "claude", "events": [{"kind": "coding", "t": t0, "tool": "Edit", "target": "a.py"}],
            "last_t": t0, "end_turn": False}
    assert session_status(sess, t0 + 30, False, 90) == ("active", "coding")
    assert session_status(sess, t0 + 200, False, 90) == ("idle", "idle")
    assert session_status(sess, t0 + 200, True, 90) == ("active", "coding")
    sess["events"].append({"kind": "message", "t": t0 + 5, "tool": "", "target": ""})
    sess["end_turn"] = True
    assert session_status(sess, t0 + 200, True, 90)[0] == "waiting"
    assert session_status(sess, t0 + 200, False, 90)[0] == "idle"
    sess["events"].append({"kind": "done", "t": t0 + 6, "tool": "", "target": ""})
    assert session_status(sess, t0 + 10, True, 90) == ("idle", "idle")


def test_replay_list_and_load(cfg):
    data = list_sessions(cfg)
    assert len(data["sessions"]) == 2
    assert data["recommended"] in {s["id"] for s in data["sessions"]}
    claude = next(s for s in data["sessions"] if s["source"] == "claude")
    assert claude["tool_events"] >= 6 and claude["project"] == "demo"
    rep = load_replay(cfg, claude["id"])
    assert rep["session_id"] == "11111111-2222-3333-4444-555555555555"
    ts = [e["t"] for e in rep["events"]]
    assert ts == sorted(ts)
    assert all(not k.startswith("_") for e in rep["events"] for k in e)
    blob = json.dumps(rep)
    for m in PRIVATE_MARKERS:
        assert m not in blob
    assert load_replay(cfg, "claude-doesnotexist") is None


def test_git_project_info(cfg, tmp_path):
    import subprocess
    repo = tmp_path / "projects" / "website"
    repo.mkdir(parents=True)
    env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@e", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@e")
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    (repo / "a.txt").write_text("x")
    subprocess.run(["git", "-C", str(repo), "add", "."], check=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-qm", "First version TOKEN=secret123"], check=True, env=env)
    (repo / "b.txt").write_text("y")
    st = build_state(cfg)
    room = next(r for r in st["rooms"] if r["name"] == "website")
    assert room["branch"] == "main" and room["dirty"] == 1
    assert room["last_commit"]["subject"].startswith("First version")
    assert "secret123" not in room["last_commit"]["subject"]
