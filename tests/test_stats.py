"""Scoreboard: working time, periods, commits and categories."""
import json
import os
import subprocess
import time
import urllib.error
import urllib.request

import pytest

from office import state, stats
from office.events import iso
from office.state import discover_files, project_id, project_key, project_name

NOW = time.time() // 300 * 300 + 150


@pytest.fixture
def world(tmp_path):
    state._scan_cache.clear()
    cfg = {"claude_projects_dir": str(tmp_path / "logs"), "codex_sessions_dir": "", "project_dirs": [str(tmp_path / "p")],
           "stats_file": str(tmp_path / "s.json"), "categories_file": str(tmp_path / "o.json"),
           "categories": {"Clients": ["client"], "Music": ["mix", "remix"]}}
    (tmp_path / "p").mkdir()

    def log(name, recs, mode="w", project="clientportal"):
        d = tmp_path / "p" / project
        d.mkdir(exist_ok=True)
        f = tmp_path / "logs" / "x" / (name + ".jsonl")
        f.parent.mkdir(parents=True, exist_ok=True)
        with open(f, mode) as fh:
            for ago, tool in recs:
                fh.write(json.dumps({"cwd": str(d), "timestamp": iso(NOW - ago), "message": {"content": [{"type": "tool_use" if tool else "text", "text": "SECRET"}]}}) + "\n")
        state._scan_cache.clear()
        return d
    return cfg, log, lambda: stats.Stats(cfg, discover_files, project_key, project_name, project_id)


def hours(s, w="d1"):
    return s.summarize(NOW)["total"][w]["hours"]


def test_working_time_and_periods(world):
    cfg, log, make = world
    log("a", [(3600, True), (2400, False), (600, False)])       # the 20 min tool counts, the 30 min silence after it does not
    log("b", [(3 * 86400, False)]), log("c", [(20 * 86400, False)], project="remix-tool")
    s = make()
    s.collect(NOW)
    t = s.result["total"]
    assert t["d1"]["hours"] == pytest.approx(6 * 5 / 60, abs=.06)  # 5 blocks + 1
    assert [t[w]["sessions"] for w in ("d1", "d7", "d30")] == [1, 2, 3]
    assert [t[w]["projects"] for w in ("d1", "d7", "d30")] == [1, 1, 2]
    assert {p["name"]: p["part"] for p in s.result["projects"]} == {"clientportal": "Clients", "remix-tool": "Music"}
    assert "SECRET" not in open(cfg["stats_file"]).read()


def test_only_new_lines_and_kept(world):
    cfg, log, make = world
    log("a", [(3000, False)])
    s = make()
    s.collect(NOW)
    first = s.result["total"]["d1"]["hours"]
    log("a", [(900, False)], mode="a")
    s.collect(NOW)
    assert s.result["total"]["d1"]["hours"] == pytest.approx(first * 2, abs=.06)
    os.remove(os.path.join(cfg["claude_projects_dir"], "x", "a.jsonl"))  # Claude deletes old logs; the count stays
    state._scan_cache.clear()
    s2 = make()
    s2.collect(NOW)
    assert s2.result["total"]["d1"] == s.result["total"]["d1"]


def test_commits_only_your_own_and_not_double(world, tmp_path):
    cfg, log, make = world
    d = log("a", [(60, False)])

    def git(*a, cwd=d):
        subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True)
    git("init", "-q"), git("config", "user.email", "me@x"), git("config", "user.name", "me")
    git("commit", "--allow-empty", "-qm", "one"), git("commit", "--allow-empty", "-qm", "two")
    git("-c", "user.email=other@x", "commit", "--allow-empty", "-qm", "by someone else")
    git("clone", "-q", str(d), str(tmp_path / "p" / "copy"))
    subprocess.run(["git", "config", "user.email", "me@x"], cwd=tmp_path / "p" / "copy", check=True)
    s = make()
    s.collect(time.time())
    assert s.result["total"]["d1"]["commits"] == 2


def test_cloud_work_and_choosing_a_category(world):
    cfg, log, make = world
    s = make()
    a = {"id": "cloud-x", "status": "active", "project_name": "Newsletter"}
    s.note_cloud([a, {**a, "status": "idle", "id": "y"}], NOW), s.note_cloud([a], NOW + 1)
    r = s.summarize(NOW)
    assert r["total"]["d1"]["hours"] == .1 and r["projects"][0]["part"] == "Other"
    pid = r["projects"][0]["id"]
    assert not s.choose(pid, "Does not exist") and not s.choose("../x", "Clients") and s.choose(pid, "Clients")
    assert s.result["projects"][0]["part"] == "Clients" and make().chosen == {pid: "Clients"}


def test_another_website_may_not_change_anything(world):
    from server import serve_in_thread
    srv, _ = serve_in_thread({**world[0], "stats": True, "bots_dirs": []})
    base = f"http://127.0.0.1:{srv.server_port}"

    def post(origin, ctype="application/json"):
        req = urllib.request.Request(base + "/api/category", b'{"project":"p-0123456789","category":"Clients"}', {"Origin": origin, "Content-Type": ctype})
        try:
            return urllib.request.urlopen(req, timeout=5).status
        except urllib.error.HTTPError as e:
            return e.code
    assert (post("https://evil.example"), post(base, "text/plain"), post(base)) == (403, 403, 200)
    srv.shutdown()


def test_own_time_only_counts_what_you_typed(world):
    cfg, log, make = world
    base = NOW // 600 * 600 - 3000

    def rec(t, content, **kw):
        return {"type": "user", "cwd": str(os.path.join(cfg["project_dirs"][0], "clientportal")), "timestamp": iso(t), "message": {"role": "user", "content": content}, **kw}
    log("a", [])
    d = os.path.join(cfg["claude_projects_dir"], "x")
    rows = {"a": [rec(base, "do this"), rec(base + 60, [{"type": "text", "text": "and this"}]), rec(base + 700, [{"type": "tool_result", "content": "ok"}]),
                  rec(base + 1300, "<command-name>/clear</command-name>"), rec(base + 1300, "meta", isMeta=True), rec(base + 1300, "sub", isSidechain=True)],
            "b": [rec(base + 120, "meanwhile in another session"), rec(base + 1900, "later")]}
    for n, rs in rows.items():
        with open(os.path.join(d, n + ".jsonl"), "w") as fh:
            fh.writelines(json.dumps(r) + "\n" for r in rs)
    state._scan_cache.clear()
    s = make()
    s.set_option("review", 0)
    s.collect(NOW)
    assert s.result["compare"]["d1"]["mine"] == round(2 / 6, 1)      # two blocks of 10 minutes, parallel counts once
    hand = s.result["compare"]["d7"]["by_hand"]
    assert hand == pytest.approx(s.result["total"]["d7"]["hours"] * 2, abs=.3) and s.result["factor"] == 2
    assert not s.set_option("factor", 100) and not s.set_option("factor", "2") and not s.set_option("parts", 2) and s.set_option("factor", 5)
    assert s.result["compare"]["d7"]["by_hand"] == pytest.approx(hand / 2 * 5, abs=.4) and make().factor() == 5


def test_codex_message_and_old_count(world):
    assert stats.typed_by_human(b'{"type":"event_msg","payload":{"type":"user_message","message":"hi"}}')
    assert not stats.typed_by_human(b'{"type":"response_item","payload":{"type":"message","role":"user","content":[]}}')
    cfg, log, make = world
    log("a", [(600, False)])
    s = make()
    s.collect(NOW)
    for r in s.files.values():
        del r["mine"]
    s.collect(NOW)
    assert all("mine" in r for r in s.files.values())


def test_review_time_and_productivity(world):
    cfg, log, make = world
    base, d = NOW // 600 * 600 - 7200, os.path.join(cfg["claude_projects_dir"], "x")
    cwd = str(os.path.join(cfg["project_dirs"][0], "clientportal"))
    log("a", [])

    def rec(t, who, content):
        return {"type": who, "cwd": cwd, "timestamp": iso(t), "message": {"role": who, "content": content}}
    text, tool = [{"type": "text", "text": "done"}], [{"type": "tool_use", "id": "1", "name": "Bash", "input": {}}]
    rows = [rec(base, "user", "build this"), rec(base + 1200, "assistant", text),
            {"type": "file-history-snapshot", "timestamp": iso(base + 1919)}, rec(base + 1920, "user", "looks good, now this"),   # 12 min of review
            rec(base + 1980, "assistant", text), rec(base + 1990, "assistant", tool), rec(base + 2400, "user", "in between"),          # the agent was still busy
            rec(base + 2460, "assistant", text), rec(base + 2460 + 1800, "user", "back from lunch")]                                # too long: does not count
    with open(os.path.join(d, "a.jsonl"), "w") as fh:
        fh.writelines(json.dumps(r) + "\n" for r in rows)
    state._scan_cache.clear()
    s = make()
    s.collect(NOW)
    c = s.result["compare"]["d1"]
    assert c["steer"] == round(4 / 6, 1) and c["check"] == round(10 / 60, 1) and c["outside"] == 0   # 2 of the 12 min fall in a typing block
    assert c["mine"] == pytest.approx(c["steer"] + c["check"] + c["outside"], abs=.11)
    assert c["times"] == pytest.approx(c["by_hand"] / c["mine"], abs=.15) and c["faster"] <= c["times"]
    assert s.set_option("review", 120) and s.result["compare"]["d1"]["outside"] == 2 and make().review() == 120
    before = s.result["compare"]["d1"]["by_hand"]
    s.note_cloud([{"id": "cloud-x", "status": "active", "project_name": "Cloudy"}], NOW)
    assert s.summarize(NOW)["compare"]["d1"]["by_hand"] == before   # cloud work does not make you look more productive


def codex_log(cfg, tmp_path, name, source, cwd):
    d = tmp_path / "codex"
    d.mkdir(exist_ok=True)
    cfg["codex_sessions_dir"] = str(d)
    rows = [{"timestamp": iso(NOW - 1000), "type": "session_meta", "payload": {"id": name, "cwd": str(cwd), "source": source}},
            {"timestamp": iso(NOW - 990), "type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "UserMessage", "content": [{"type": "text", "text": "SECRET"}]}}},
            {"timestamp": iso(NOW - 800), "type": "event_msg", "payload": {"type": "agent_message", "message": "SECRET"}}]
    (d / f"rollout-{name}.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n")


@pytest.mark.parametrize("source,mine", [("vscode", 1), ("exec", 0), ({"subagent": "review"}, 0)])
def test_new_codex_messages_and_automatic_sessions(world, tmp_path, source, mine):
    cfg, log, make = world
    codex_log(cfg, tmp_path, "a", source, tmp_path / "p")
    s = make()
    s.collect(NOW)
    rec = next(iter(s.files.values()))
    assert len(rec["mine"]) == 1 and bool(s.result["total"]["d1"]["hours"]) and rec["auto"] == (not mine)
    assert bool(s.result["compare"]["d1"]["steer"]) == bool(mine)


def test_helper_processes_do_not_count(world, tmp_path):
    cfg, log, make = world
    cfg["ignore_dirs"] = [str(tmp_path / "p" / "helper")]
    log("a", [(3600, False)], project="helper")
    s = make()
    s.collect(NOW)
    assert not s.result["total"]["d1"]["hours"]


@pytest.mark.parametrize("path,name", [("/x/quality/projects/" + "a1" * 20 + "/claude", "quality"), ("/x/.codex/.chatgpt-projects/g-p-123", "ChatGPT project"), ("/x/plain", "plain")])
def test_readable_project_names(path, name):
    assert project_name(project_key(path)) == name
