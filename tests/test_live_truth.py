"""Is the live view true? Long tools, subagents, processes and many projects at once."""
import json
import os
import time

import pytest

from office import gitinfo, procs, state
from office.events import iso
from office.state import build_state
from office.tail import clear_cache

NOW = 1_800_000_000.0


def ts(ago):
    return iso(NOW - ago)


def user(sid, cwd, ago, text="task"):
    return {"type": "user", "sessionId": sid, "cwd": cwd, "timestamp": ts(ago), "message": {"role": "user", "content": text}}


def tool(sid, cwd, ago, tid, name="Bash", inp=None, **extra):
    return {"type": "assistant", "sessionId": sid, "cwd": cwd, "timestamp": ts(ago), **extra, "message": {
        "role": "assistant", "stop_reason": "tool_use",
        "content": [{"type": "tool_use", "id": tid, "name": name, "input": inp or {"command": "npm run build"}}]}}


def result(sid, cwd, ago, tid, **extra):
    return {"type": "user", "sessionId": sid, "cwd": cwd, "timestamp": ts(ago), **extra,
            "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": tid, "content": "ok"}]}}


def say(sid, cwd, ago, stop="end_turn", kind="text"):
    return {"type": "assistant", "sessionId": sid, "cwd": cwd, "timestamp": ts(ago),
            "message": {"role": "assistant", "stop_reason": stop, "content": [{"type": kind, kind: "PRIVATE text"}]}}


@pytest.fixture
def world(tmp_path, monkeypatch):
    clear_cache()
    state._scan_cache.clear()
    root = tmp_path / ".claude" / "projects"
    cdx = tmp_path / ".codex" / "sessions"
    root.mkdir(parents=True)
    cdx.mkdir(parents=True)
    live = []
    monkeypatch.setattr(procs, "live_processes", lambda max_age=3.0: live)

    class W:
        cfg = {"claude_projects_dir": str(root), "codex_sessions_dir": str(cdx), "project_dirs": [], "bots_dirs": [],
               "visible_hours": 24}

        def write(self, rel, recs, base=root):
            p = base / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("\n".join(json.dumps(r) for r in recs) + "\n")
            os.utime(p, (NOW, NOW))

        def codex(self, rel, recs):
            self.write(rel, recs, cdx)

        def proc(self, pid, cwd, kind="claude", up=36000, host=False):
            live.append({"pid": pid, "kind": kind, "cwd": cwd, "etime": "", "started": NOW - up, "host": host})

        def pidfile(self, pid, sid):
            d = tmp_path / ".claude" / "sessions"
            d.mkdir(exist_ok=True)
            (d / f"{pid}.json").write_text(json.dumps({"pid": pid, "sessionId": sid}))

        def state(self, **kw):
            state._scan_cache.clear()
            return build_state(dict(self.cfg, **kw), now=NOW)

        def agent(self, sid):
            return next(a for a in self.state()["agents"] if a["session_id"] == sid)
    return W()


def test_long_build_stays_active(world):
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 1300), tool("s1", "/w/a", 1200, "t1")])
    world.proc(10, "/w/a")
    a = world.agent("s1")
    assert (a["status"], a["activity"]) == ("active", "running")
    assert a["open_since"] == NOW - 1200 and "no result" in a["reason"]


def test_open_tool_without_any_process_expires(world):
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 1300), tool("s1", "/w/a", 1200, "t1")])
    assert world.agent("s1")["status"] == "idle"


def test_long_thinking_after_result_is_active(world):
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 500), tool("s1", "/w/a", 480, "t1"), result("s1", "/w/a", 400, "t1")])
    world.proc(10, "/w/a")
    assert (world.agent("s1")["status"], world.agent("s1")["activity"]) == ("active", "thinking")


def test_thinking_block_does_not_end_turn(world):
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 200), say("s1", "/w/a", 150, stop=None, kind="thinking")])
    world.proc(10, "/w/a")
    assert world.agent("s1")["status"] == "active"


def test_finished_turn_waits_then_takes_a_break(world):
    world.proc(10, "/w/a")
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 200), say("s1", "/w/a", 100)])
    assert world.agent("s1")["status"] == "waiting"
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 2100), say("s1", "/w/a", 2000)])
    clear_cache()
    assert world.agent("s1")["status"] == "idle"


def test_open_question_keeps_waiting(world):
    world.proc(10, "/w/a")
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 5000), tool("s1", "/w/a", 4000, "q", "AskUserQuestion", {"x": 1})])
    assert world.agent("s1")["status"] == "waiting"


def test_interrupted_turn_is_not_active(world):
    world.proc(10, "/w/a")
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 60), tool("s1", "/w/a", 50, "t1"), user("s1", "/w/a", 40, "[Request interrupted by user]")])
    assert world.agent("s1")["status"] == "idle"


def test_subagent_is_visible_and_disappears_when_done(world):
    world.proc(10, "/w/a")
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 700), tool("s1", "/w/a", 690, "t1", "Task", {"prompt": "PRIVATE"})])
    side = {"isSidechain": True, "agentId": "abc"}
    sub = [dict(user("s1", "/w/a", 689, "PRIVATE prompt"), **side), tool("s1", "/w/a", 400, "x1", "Read", {"file_path": "/w/a/b.py"}, **side)]
    world.write("-w-a/s1/subagents/agent-abc.jsonl", sub)
    st = world.state()
    assert st["counts"]["active"] == 2
    s = next(a for a in st["agents"] if a["sub"])
    assert s["activity"] == "reading" and s["pid"] == 10 and s["parent_session"] == "s1" and s["session_id"] == "agent-abc"
    assert "PRIVATE" not in json.dumps(st)
    assert st["sources"]["claude"]["files"] == 1
    world.write("-w-a/s1/subagents/agent-abc.jsonl", sub + [result("s1", "/w/a", 20, "x1", **side), dict(say("s1", "/w/a", 10), **side)])
    clear_cache()
    assert not any(a["sub"] for a in world.state()["agents"])


def test_pid_file_links_right_session_in_same_folder(world):
    for i, sid in enumerate(("s1", "s2")):
        world.write(f"-w-a/{sid}.jsonl", [user(sid, "/w/a", 900 + i), tool(sid, "/w/a", 800 + i, "t")])
    world.proc(10, "/w/a")
    world.pidfile(10, "s2")
    st = {a["session_id"]: a for a in world.state(max_on_break=9)["agents"]}
    assert st["s2"]["status"] == "active" and st["s2"]["pid"] == 10
    assert "s1" not in st  # no evidence of work: do not show as busy


def test_process_started_later_is_not_proof(world):
    world.write("-w-a/s1.jsonl", [user("s1", "/w/a", 5000), tool("s1", "/w/a", 4900, "t1")])
    world.proc(10, "/w/a", up=60)
    assert world.agent("s1")["status"] == "idle"


def test_every_busy_project_gets_a_room_of_its_own_even_with_25(world):
    for i in range(25):
        world.write(f"-w-p{i}/s{i}.jsonl", [user(f"s{i}", f"/w/p{i}", 30), tool(f"s{i}", f"/w/p{i}", 20, "t")])
    st = world.state()
    assert len(st["rooms"]) == len({r["id"] for r in st["rooms"]}) == 25 and st["counts"]["active"] == 25
    assert {a["project"] for a in st["agents"] if a["status"] == "active"} == {r["id"] for r in st["rooms"]}
    assert st["counts"]["hidden_busy"] == st["counts"]["projects_without_room"] == 0 and not st["offstage"]


def test_above_the_limit_the_office_says_what_does_not_fit(world):
    for i in range(14):
        world.write(f"-w-p{i}/s{i}.jsonl", [user(f"s{i}", f"/w/p{i}", 30), tool(f"s{i}", f"/w/p{i}", 20, "t")])
    st = world.state(max_projects=12)
    assert len(st["rooms"]) == 12 and st["counts"]["active"] == 14 and st["counts"]["projects_without_room"] == 2
    assert len(st["offstage"]) == 2 and all(a["status"] == "active" and a["project_name"] for a in st["offstage"])
    assert sum(1 for b in st["board"] if b["active"]) == 14 and sum(1 for b in st["board"] if b["active"] and not b["room"]) == 2


def test_busy_project_beats_recent_idle_ones(world):
    for i in range(6):
        world.write(f"-w-i{i}/i{i}.jsonl", [user(f"i{i}", f"/w/i{i}", 30), say(f"i{i}", f"/w/i{i}", 10)])
    world.write("-w-long/L.jsonl", [user("L", "/w/long", 900), tool("L", "/w/long", 800, "t")])
    world.proc(10, "/w/long")
    assert world.state()["rooms"][0]["name"] == "long"


def codex_recs(*items, src="cli"):
    recs = [{"type": "session_meta", "timestamp": ts(2000), "payload": {"id": "c1", "cwd": "/w/c", "source": src}}]
    for ago, typ, payload in items:
        recs.append({"type": typ, "timestamp": ts(ago), "payload": payload})
    return recs


CALL = {"type": "function_call", "name": "shell", "call_id": "k", "arguments": json.dumps({"command": ["bash", "-lc", "npm run build"]})}
MSG = {"type": "message", "role": "assistant", "content": []}


def test_codex_app_server_and_interim_message(world):
    world.proc(20, "/", kind="codex", host=True)
    world.codex("2027/01/r.jsonl", codex_recs((900, "event_msg", {"type": "task_started"}), (880, "response_item", MSG), (800, "response_item", CALL)))
    a = world.agent("c1")
    assert a["status"] == "active" and a["open_since"] == NOW - 800
    world.codex("2027/01/r.jsonl", codex_recs((900, "event_msg", {"type": "task_started"}), (300, "response_item", MSG)))
    clear_cache()
    assert world.agent("c1")["activity"] == "thinking"
    world.codex("2027/01/r.jsonl", codex_recs((900, "event_msg", {"type": "task_started"}), (300, "event_msg", {"type": "task_complete"})))
    clear_cache()
    assert world.agent("c1")["status"] == "idle"


def test_codex_metadata_survives_large_file(world):
    big = [(1000 - i * 0.01, "response_item", {"type": "message", "role": "assistant", "content": [{"text": "x" * 900}]}) for i in range(1200)]
    world.codex("2027/01/r.jsonl", codex_recs((1100, "event_msg", {"type": "task_started"}), *big, (30, "response_item", CALL)))
    a = world.agent("c1")
    assert a["project_name"] == "c" and a["status"] == "active" and a["truncated"]


@pytest.mark.parametrize("comm,args,kind", [
    ("/Users/x/Library/Application Support/Claude/claude-code/2.9.1/claude.app/Contents/MacOS/claude",
     "/Users/x/Library/Application Support/Claude/claude-code/2.9.1/claude.app/Contents/MacOS/claude --resume", "claude"),
    ("/Applications/Claude.app/Contents/MacOS/Claude", "/Applications/Claude.app/Contents/MacOS/Claude", None),
    ("/Applications/Codex.app/Contents/Resources/codex", "/Applications/Codex.app/Contents/Resources/codex app-server", "codex"),
    ("/Applications/ChatGPT.app/Contents/Resources/codex-code-mode-host", "/Applications/ChatGPT.app/Contents/Resources/codex-code-mode-host", None),
    ("codex-aarch64-apple-darwin", "codex-aarch64-apple-darwin", "codex"),
    ("claude", "claude", "claude"),
    ("node", "node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js", "claude"),
    ("/bin/zsh", "claude-notes.sh", None),
])
def test_process_recognition(comm, args, kind):
    assert procs._kind(args, comm) == kind


def test_etime():
    assert procs._started("01:05", 1000.0) == 935.0
    assert procs._started("2-01:00:00", 200000.0) == 200000 - 2 * 86400 - 3600


def test_worktree_counts_for_main_project(tmp_path):
    (tmp_path / "app/.git/worktrees/fix").mkdir(parents=True)
    wt = tmp_path / "app/.claude/worktrees/fix"
    wt.mkdir(parents=True)
    (wt / ".git").write_text(f"gitdir: {tmp_path}/app/.git/worktrees/fix\n")
    assert gitinfo.find_root(str(wt)) == str(tmp_path / "app")


def test_state_is_fast_with_many_logs(world):
    for i in range(1500):
        world.write(f"-w-q{i % 40}/z{i}.jsonl", [user(f"z{i}", f"/w/q{i % 40}", 90000)])
    build_state(world.cfg, now=NOW)
    t = time.time()
    build_state(world.cfg, now=NOW)
    assert time.time() - t < 1.5


def test_busy_project_keeps_its_room_when_office_is_full(world):
    keep, cfg = {}, dict(world.cfg, max_projects=8)
    for i in range(8):
        world.write(f"-w-p{i}/s{i}.jsonl", [user(f"s{i}", f"/w/p{i}", 60), tool(f"s{i}", f"/w/p{i}", 50, "t")])
    first = {r["name"] for r in build_state(cfg, now=NOW, keep=keep)["rooms"]}
    world.write("-w-new/n.jsonl", [user("n", "/w/new", 3), tool("n", "/w/new", 1, "t")])
    state._scan_cache.clear()
    st = build_state(cfg, now=NOW, keep=keep)
    assert {r["name"] for r in st["rooms"]} == first
    assert next(b for b in st["board"] if b["name"] == "new")["active"] == 1


def test_a_room_stays_when_a_project_stops_for_a_moment(world):
    keep = {}
    for i in range(9):
        world.write(f"-w-p{i}/s{i}.jsonl", [user(f"s{i}", f"/w/p{i}", 60), tool(f"s{i}", f"/w/p{i}", 50, "t")])
    assert len(build_state(world.cfg, now=NOW, keep=keep)["rooms"]) == 9
    world.write("-w-p7/s7.jsonl", [user("s7", "/w/p7", 2000), say("s7", "/w/p7", 1900)])
    state._scan_cache.clear()
    assert "p7" in {r["name"] for r in build_state(world.cfg, now=NOW + 60, keep=keep)["rooms"]}
    state._scan_cache.clear()
    assert "p7" not in {r["name"] for r in build_state(world.cfg, now=NOW + 700, keep=keep)["rooms"]}


def test_a_music_project_gets_a_studio_and_takes_no_office(world):
    for i in range(5):
        world.write(f"-w-p{i}/s{i}.jsonl", [user(f"s{i}", f"/w/p{i}", 90000), say(f"s{i}", f"/w/p{i}", 80000 + i)])
    world.write("-w-podcast/m.jsonl", [user("m", "/w/podcast", 80500), say("m", "/w/podcast", 80400)])
    rooms = build_state(dict(world.cfg, visible_hours=48), now=NOW, studio=lambda k: k.endswith("podcast"))["rooms"]
    assert [r["name"] for r in rooms if r["studio"]] == ["podcast"] and sum(1 for r in rooms if not r["studio"]) == 4
