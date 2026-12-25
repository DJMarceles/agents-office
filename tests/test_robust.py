"""One strange line, file or setting may never bring down the whole office."""
import datetime as dt
import http.client
import json
import os
import shutil
import subprocess
import threading
import time

import pytest

from office import gitinfo, replay
from office.config import ROOT
from office.state import build_state
from office.stats import Stats
from server import serve_in_thread


def write(path, *rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in rows))
    return path


def stamp(ago=5):
    return dt.datetime.fromtimestamp(time.time() - ago, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def good(folder, cwd="/work/shop"):
    return write(folder / "-work-shop" / "good.jsonl",
                 {"type": "user", "timestamp": stamp(9), "cwd": cwd, "sessionId": "good", "message": {"role": "user", "content": "hi"}},
                 {"type": "assistant", "timestamp": stamp(8), "cwd": cwd, "sessionId": "good",
                  "message": {"content": [{"type": "tool_use", "id": "a", "name": "Read", "input": {"file_path": cwd + "/a.py"}}]}})


def codex(folder, *rows, cwd="/work/other"):
    return write(folder / "2026" / "12" / "25" / "rollout-strange.jsonl", {"type": "session_meta", "timestamp": stamp(9), "payload": {"id": "x", "cwd": cwd}}, *rows)


STRANGE = {
    "test output with metadata of its own": [
        {"type": "response_item", "timestamp": stamp(7), "payload": {"type": "function_call", "name": "shell", "call_id": "c", "arguments": '{"command": "npm test"}'}},
        {"type": "response_item", "timestamp": stamp(6), "payload": {"type": "function_call_output", "call_id": "c", "output": '{"output": "1 passed", "metadata": null}'}}],
    "a call without the usual shape": [
        {"type": "response_item", "timestamp": stamp(7), "payload": {"type": "local_shell_call", "call_id": ["c"], "action": "ls"}}],
    "a time that does not exist": [{"type": "event_msg", "timestamp": 1e300, "payload": {"type": "task_started"}}],
}


@pytest.mark.parametrize("what", STRANGE)
def test_a_strange_log_does_not_empty_the_office(cfg, tmp_path, what):
    cfg.update(claude_projects_dir=str(tmp_path / "claude"), codex_sessions_dir=str(tmp_path / "codex"), visible_hours=24)
    good(tmp_path / "claude")
    codex(tmp_path / "codex", *STRANGE[what])
    assert "shop" in {b["name"] for b in build_state(cfg)["board"]}
    assert replay.list_sessions(cfg)["sessions"]


def stats(cfg, files):
    return Stats(cfg, lambda _cfg: [{"source": "claude", "path": str(p), "sub": False, "mtime": 0, "size": os.path.getsize(p)} for p in files],
                 lambda c: c, os.path.basename, lambda k: "p-" + k[-10:].rjust(10, "0"))


def test_a_strange_log_does_not_stop_the_count(cfg, tmp_path, capsys):
    deep, odd = tmp_path / "deep.jsonl", write(tmp_path / "odd.jsonl", {"type": "user", "timestamp": stamp(), "cwd": "/work/odd"})
    deep.write_text('{"type":"user","role":"user","timestamp":"%s","cwd":"/work/x","message":%s}\n' % (stamp(), "[" * 200000 + "]" * 200000))
    s, find = stats(cfg, [deep, odd, good(tmp_path / "claude")]), lambda cwd: 1 / 0 if cwd == "/work/odd" else cwd
    s.project_key = find
    s.collect()
    s.collect()
    assert s.ready and "shop" in {p["name"] for p in s.result["projects"]}
    said = capsys.readouterr().out
    assert said.count("not counted") == 1 and "odd" not in said       # says so once, without a path


def test_a_failed_count_is_reported(cfg, monkeypatch, capsys):
    s = stats(cfg, [])
    monkeypatch.setattr(s, "collect", lambda: 1 / 0)
    s.run(every=0.01)
    time.sleep(0.3)
    assert capsys.readouterr().out.count("ZeroDivisionError") == 1


def test_the_count_does_not_hold_up_the_office(cfg, tmp_path, monkeypatch):
    s, free = stats(cfg, [good(tmp_path / "claude")]), []

    def slow(_dirs):       # macOS is asking for permission
        if threading.current_thread() is not t:      # the office of an earlier test, still counting in the background
            return []
        free.append(s.lock.acquire(timeout=0.2))
        if free[-1]:
            s.lock.release()
        return []
    monkeypatch.setattr(gitinfo, "scan", slow)
    t = threading.Thread(target=s.collect)
    t.start()
    t.join(10)
    assert free == [True]


def test_ignored_folders_are_nowhere(cfg, tmp_path):
    hidden = tmp_path / "projects" / "hidden"
    hidden.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(hidden)], check=True)
    cfg.update(claude_projects_dir=str(tmp_path / "claude"), codex_sessions_dir=str(tmp_path / "codex"), visible_hours=24)
    good(tmp_path / "claude", cwd=str(hidden))
    assert "hidden" in json.dumps([build_state(cfg)["rooms"], replay.list_sessions(cfg), replay.load_timeline(cfg)])
    cfg["ignore_dirs"] = [str(hidden)]
    for shown in (build_state(cfg)["rooms"], replay.list_sessions(cfg), replay.load_timeline(cfg), replay.load_parallel(cfg)):
        assert "hidden" not in json.dumps(shown)


def test_an_impossible_question_gets_an_answer(cfg, tmp_path):
    cfg.update(stats=True, hours_dir=str(tmp_path / "hours"))
    srv, _ = serve_in_thread(cfg)
    try:
        port = srv.server_address[1]
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        c.request("POST", "/api/hours", json.dumps({"from": "9999-12-30", "to": "9999-12-31"}), {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}"})
        r = c.getresponse()
        assert r.status == 400 and json.loads(r.read())["error"] == "Choose a valid period"
    finally:
        srv.shutdown()
        srv.server_close()


def test_an_unexpected_mistake_gets_an_answer_too(cfg, monkeypatch):
    srv, _ = serve_in_thread(cfg)
    try:
        monkeypatch.setattr("server.opener.handle", lambda *_: 1 / 0)
        port = srv.server_address[1]
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        c.request("POST", "/api/open", json.dumps({"id": "x"}), {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}"})
        r = c.getresponse()
        assert r.status == 500 and json.loads(r.read()) == {"error": "ZeroDivisionError"}
    finally:
        srv.shutdown()
        srv.server_close()


@pytest.mark.parametrize("url, good", [("https://relay.example", True), ("http://127.0.0.1:8123", True), ("http://127.0.0.1", True),
                                       ("http://127.0.0.1.evil.example", False), ("http://127.0.0.1" + "@evil.example", False), ("http://relay.example", False)])
def test_the_key_never_goes_over_an_open_line(tmp_path, url, good):
    from office.external import cloud_settings
    (tmp_path / "cloud.json").write_text(json.dumps({"url": url, "token": "k"}))
    assert bool(cloud_settings({"cloud_file": str(tmp_path / "cloud.json")})[0]) is good


def test_start_command_uses_your_own_port(tmp_path):
    for name in ("office", "start.command", "office.config.json"):
        (shutil.copytree if os.path.isdir(os.path.join(ROOT, name)) else shutil.copy)(os.path.join(ROOT, name), tmp_path / name)
    (tmp_path / "server.py").write_text("import sys; print('ARGS', *sys.argv[1:])")
    (tmp_path / "bin").mkdir()
    for name, code in (("open", 0), ("xdg-open", 0), ("curl", 7)):       # curl: no office is running, also if yours is
        (tmp_path / "bin" / name).write_text(f"#!/bin/sh\nexit {code}\n")
        os.chmod(tmp_path / "bin" / name, 0o755)
    env = {k: v for k, v in os.environ.items() if not k.startswith("OFFICE_")} | {"PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}"}

    def port(**extra):
        return subprocess.run([str(tmp_path / "start.command")], env={**env, **extra}, stdin=subprocess.DEVNULL, capture_output=True, text=True).stdout
    assert "ARGS --port 8765" in port()
    (tmp_path / "office.local.json").write_text('{"port": 18911}')
    assert "ARGS --port 18911" in port()
    assert "ARGS --port 18912" in port(OFFICE_PORT="18912")


def test_cloud_installer_leaves_unreadable_settings_alone(tmp_path):
    claude = tmp_path / ".claude"
    claude.mkdir()
    (claude / "settings.json").write_text('{"permissions": {},}')       # one comma too many
    r = subprocess.run(["bash", os.path.join(ROOT, "cloud", "install.sh")], env={**os.environ, "HOME": str(tmp_path), "OFFICE_URL": "https://relay.example"}, capture_output=True, text=True)
    assert (claude / "settings.json").read_text() == '{"permissions": {},}'
    assert "settings.json" in r.stderr


def test_mac_installer_takes_a_folder_from_where_you_are(tmp_path):
    """Runs the real script up to the build, with stand-ins for the programs of macOS."""
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    for name, body in {"uname": "echo Darwin", "sw_vers": "echo 15.0", "xcrun": "exit 0", "sips": "exit 9"}.items():
        (bin_ / name).write_text(f"#!/bin/sh\n{body}\n")
        os.chmod(bin_ / name, 0o755)
    shutil.copytree(os.path.join(ROOT, "mac-app"), tmp_path / "office" / "mac-app")
    subprocess.run(["bash", str(tmp_path / "office" / "mac-app" / "install.sh"), "My apps"], cwd=tmp_path, env={**os.environ, "PATH": f"{bin_}:{os.environ['PATH']}"}, capture_output=True)
    assert (tmp_path / "My apps").is_dir() and not (tmp_path / "office" / "mac-app" / "My apps").exists()
