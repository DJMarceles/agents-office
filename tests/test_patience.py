"""A folder that does not answer (macOS is asking for permission) may never stop the office."""
import os
import threading
import time

import pytest

from office import gitinfo, patience, state
from office.state import build_state


@pytest.fixture
def mac(tmp_path, monkeypatch):
    """A home folder on a Mac where opening Documents waits until you answer."""
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setattr(patience.sys, "platform", "darwin")
    monkeypatch.setattr(patience, "WAIT", 0.2)
    monkeypatch.setattr(patience.ask, "__defaults__", (None, 0.2))
    monkeypatch.setattr(patience, "_jobs", {}), monkeypatch.setattr(patience, "_known", {})
    monkeypatch.setattr(gitinfo, "_cache", {})
    state._scan_cache.clear()
    answered, real = threading.Event(), os.listdir
    asked = []

    def listdir(path="."):
        if str(path).startswith(str(tmp_path / "Documents")):
            asked.append(path)
            answered.wait(10)
        return real(path)
    monkeypatch.setattr(gitinfo.os, "listdir", listdir)
    for base, name in (("Documents", "locked"), ("Documents/more", "locked too"), ("Projects", "open")):
        (tmp_path / base / name / ".git").mkdir(parents=True)
    yield tmp_path, answered, asked
    answered.set()



def test_the_office_goes_on_and_catches_up(mac):
    home, answered, asked = mac
    cfg = {"claude_projects_dir": "", "codex_sessions_dir": "", "project_dirs": [str(home / "Documents"), str(home / "Documents" / "more"), str(home / "Projects")]}
    start = time.monotonic()
    names = lambda: {r["name"] for r in build_state(cfg)["rooms"]}  # noqa: E731
    assert names() == {"open"} and names() == {"open"}
    assert time.monotonic() - start < 3 and len(asked) <= 2             # it does not keep on asking
    assert patience.waiting(0) == ["Documents"] and patience.waiting() == []
    answered.set()
    until = time.monotonic() + 5
    while names() != {"open", "locked", "locked too"} and time.monotonic() < until:
        time.sleep(0.05)
    assert names() == {"open", "locked", "locked too"} and patience.waiting(0) == []


def test_zone(mac):
    home = str(mac[0])
    assert [patience.zone(p) for p in (home + "/Documents", home + "/Documents/a/b", home + "/Documents2", home + "/Library/Mobile Documents/x", "/Volumes/disk/a", home + "/Projects/a")] \
        == ["Documents", "Documents", "", "iCloud Drive", "/Volumes/disk", ""]


def test_no_permission_keeps_what_we_knew(mac):
    def refuse(_path):
        raise PermissionError
    assert patience.ask("q", "/x", lambda p: 5) == 5
    assert patience.ask("q", "/x", refuse) == 5 and patience.ask("q", "/y", refuse, "nothing") == "nothing"
    with pytest.raises(PermissionError), patience.watched("widget", str(mac[0] / "Desktop")):
        assert patience.waiting(0) == ["Desktop"]
        refuse("")
    assert patience.waiting(0) == []
