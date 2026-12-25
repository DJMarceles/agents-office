"""From figure to window: the right action, and never a path or command from the browser."""
import os
import shlex

import pytest

from office import external, opener

PS = """  1     0 /sbin/launchd
 50     1 /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal
 60    50 -zsh
 70    60 /Users/x/.local/bin/claude
 80     1 /Applications/Claude.app/Contents/MacOS/Claude
 90    80 /Users/x/Library/Application Support/Claude/claude-code/2.1/claude.app/Contents/MacOS/claude
 95     1 tmux
 96    95 claude"""
SID = "0f3b2c1d-1111-2222-3333-444455556666"


def test_app_behind_a_process():
    assert opener.owner_app(70, PS) == "/System/Applications/Utilities/Terminal.app"
    assert opener.owner_app(90, PS) == "/Applications/Claude.app"
    assert opener.owner_app(96, PS) is None and opener.owner_app(12345, PS) is None


@pytest.fixture
def calls(monkeypatch):
    out = []
    monkeypatch.setattr(opener.sys, "platform", "darwin")
    monkeypatch.setattr(opener, "_run", lambda cmd, timeout=60: out.append(cmd) or ("ok" if cmd[0] == "osascript" else PS))
    return out


def test_right_action_per_agent(calls, tmp_path):
    d = tmp_path / 'folder with "odd" $(characters)'
    d.mkdir()
    priv = {"agents": {
        "term": {"kind": "claude", "pid": 70, "tty": "ttys003", "cwd": str(d), "resume_id": SID},
        "app": {"kind": "claude", "pid": 90, "tty": None, "cwd": str(d), "resume_id": SID},
        "codex": {"kind": "codex", "pid": 5, "host": True, "cwd": str(d), "resume_id": SID},
        "done": {"kind": "claude", "cwd": str(d), "resume_id": SID},
        "odd": {"kind": "claude", "cwd": str(d), "resume_id": "x; rm -rf ~"}}, "projects": {"p-1": str(d)}}
    assert [opener.how(a) for a in priv["agents"].values()] == ["window", "app", "codex", "resume", "resume"]
    opener.handle(priv, {"agent": "term"})
    assert "/dev/ttys003" in calls[-1][2] and calls[-1][0] == "osascript"
    opener.handle(priv, {"agent": "app"})
    assert calls[-1] == ["open", "-a", "/Applications/Claude.app"]
    opener.handle(priv, {"agent": "codex"})
    assert calls[-1] == ["open", "codex://threads/" + SID]
    opener.handle(priv, {"agent": "done"})
    assert calls[-1][:3] == ["open", "-a", "Terminal"] and os.stat(calls[-1][3]).st_mode & 0o777 == 0o700
    with open(calls[-1][3], encoding="utf-8") as fh:
        assert f"cd {shlex.quote(str(d))} && claude --resume {SID}\n" in fh.read()
    os.remove(calls[-1][3])
    opener.handle(priv, {"project": "p-1", "action": "folder"})
    assert calls[-1] == ["open", "-R", str(d)]
    n = len(calls)
    for bad in ({"agent": "odd"}, {"agent": "/etc"}, {"project": "/etc", "action": "folder"}, {}):
        with pytest.raises(opener.OpenError):
            opener.handle(priv, bad)
    assert len(calls) == n


def test_cloud_link_only_to_claude():
    def link(ref):
        a = external.cloud_agents({"relay": [{"id": "a:", "event": "thinking", "t": 100, "ref": ref}]}, 110)[0]
        return a["link"], a["link_exact"]
    assert link("session_01AbCdEfGh23") == ("https://claude.ai/code/session_01AbCdEfGh23", True)
    assert link("javascript:alert(1)") == link("") == ("https://claude.ai/code", False)


def test_paths_stay_on_the_server(tmp_path):
    from office.state import build_state
    priv = {}
    st = build_state({"claude_projects_dir": str(tmp_path), "codex_sessions_dir": "", "project_dirs": []}, priv=priv)
    assert set(priv) == {"agents", "projects"} and "priv" not in st


def test_unusual_but_harmless_folder_names_can_be_resumed(tmp_path):
    for name, fine in (("a\u00a0b", True), ("team \U0001F468\u200d\U0001F4BB", True), ("a\nb", False), ("a\x1bb", False), ("a\u2028b", False)):
        d = tmp_path / name
        d.mkdir()
        a = {"kind": "claude", "cwd": str(d), "resume_id": SID}
        if fine:
            assert name in opener.resume_command(a)
        else:
            with pytest.raises(opener.OpenError):
                opener.resume_command(a)
