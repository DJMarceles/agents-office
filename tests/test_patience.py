"""A folder that does not answer (macOS is asking for permission) may never stop the office."""
import datetime as dt
import errno
import json
import os
import threading
import time

import pytest

from office import gitinfo, patience, state
from office.state import StateBuilder, build_state


@pytest.fixture
def mac(tmp_path, monkeypatch):
    """A home folder on a Mac where opening Documents waits until you answer."""
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setattr(patience.sys, "platform", "darwin")
    monkeypatch.setattr(patience, "WAIT", 0.2)
    monkeypatch.setattr(patience.ask, "__defaults__", (None, 0.2, 0.0))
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


@pytest.fixture
def dead_disk(tmp_path, monkeypatch):
    """A network drive that is gone: every question about it hangs until it is back."""
    monkeypatch.setattr(patience, "WAIT", 0.2)
    monkeypatch.setattr(patience.ask, "__defaults__", (None, 0.2, 0.0))
    monkeypatch.setattr(patience, "_jobs", {}), monkeypatch.setattr(patience, "_known", {})
    monkeypatch.setattr(gitinfo, "_cache", {})
    monkeypatch.setattr(state.stats.Stats, "run", lambda self: None)
    state._scan_cache.clear()
    disk, back, look = tmp_path / "gone", threading.Event(), os.stat
    main, tree = disk / "shop", disk / "trees" / "fix"
    (main / ".git" / "worktrees" / "fix").mkdir(parents=True), tree.mkdir(parents=True)
    (tree / ".git").write_text(f"gitdir: {main}/.git/worktrees/fix\n")
    log = tmp_path / "logs" / "p" / "a.jsonl"
    log.parent.mkdir(parents=True)
    now = time.time()
    log.write_text("".join(json.dumps({"type": "user", "timestamp": dt.datetime.fromtimestamp(now - 300 + i * 60, dt.timezone.utc).isoformat(), "cwd": str(tree),
                                       "sessionId": "a", "message": {"role": "user", "content": "x"}}) + "\n" for i in range(5)))

    def slow(path, *a, **kw):
        if str(path).startswith(str(disk)):
            back.wait(20)
            if back.error:
                raise OSError(back.error, "the drive does not answer")
        return look(path, *a, **kw)
    back.error = 0
    monkeypatch.setattr(os, "stat", slow)
    cfg = {"claude_projects_dir": str(tmp_path / "logs"), "codex_sessions_dir": "", "project_dirs": [], "bots_dirs": [], "stats": True,
           "stats_file": str(tmp_path / "s.json"), "categories_file": "", "hours_dir": str(tmp_path / "hours")}
    yield cfg, back, str(main), str(tree)
    back.set()


def test_a_dead_disk_does_not_stop_the_office(dead_disk):
    cfg, back, main, _ = dead_disk
    b, start = StateBuilder(cfg), time.monotonic()
    assert len(b.get(0)["agents"]) == 1 and b.leave.listing(b.get(0)) and time.monotonic() - start < 5
    back.set()
    until = time.monotonic() + 5
    while b.get(0)["rooms"][0]["name"] != "shop" and time.monotonic() < until:
        time.sleep(0.05)
    assert [r["name"] for r in b.get(0)["rooms"]] == ["shop"]


def test_hours_are_never_booked_under_a_guess(dead_disk):
    cfg, back, main, tree = dead_disk
    s = StateBuilder(cfg).stats
    s.collect()
    assert s.ready and not s.files and not s.book.logs and not s.book.meta       # no answer yet: nothing written down
    back.set()
    time.sleep(0.3)
    s.collect()                                                                   # the log itself did not change
    assert [r["key"] for r in s.files.values()] == [main] and [e["k"] for e in s.book.logs.values()] == [main] and s.book.meta


def test_an_archived_log_that_waits_does_not_stop_the_count(dead_disk, tmp_path):
    cfg, back, main, _ = dead_disk
    old = tmp_path / "archived_sessions" / "rollout-1.jsonl"
    old.parent.mkdir()
    (tmp_path / "logs" / "p" / "a.jsonl").rename(old)
    s = StateBuilder({**cfg, "codex_sessions_dir": str(tmp_path / "sessions")}).stats
    s.collect()
    assert s.ready and not s.files


def test_slow_git_is_not_a_question_from_macos(mac, monkeypatch):
    home, answered, _ = mac
    answered.set()
    (home / "Documents" / "shop" / "sub").mkdir(parents=True), (home / "Documents" / "shop" / ".git").mkdir()
    done = threading.Event()
    threading.Thread(target=patience.ask, args=("commits", str(home / "Documents" / "big"), lambda p: done.wait(5), (), 3), daemon=True).start()
    time.sleep(0.5)                                                        # longer than WAIT here, shorter than this work may take
    assert gitinfo.find_root(str(home / "Documents" / "shop" / "sub"), sure=True) == str(home / "Documents" / "shop")
    assert patience.waiting(0.3) == []
    monkeypatch.setattr(patience.time, "monotonic", lambda real=time.monotonic: real() + 3)
    assert patience.waiting(0.3) == ["Documents"]                          # but this takes too long
    done.set()


def test_a_folder_that_cannot_be_read_keeps_its_projects(tmp_path, monkeypatch):
    monkeypatch.setattr(patience, "_known", {})
    (tmp_path / "shop" / ".git").mkdir(parents=True)
    names, real = lambda: [os.path.basename(r["path"]) for r in gitinfo.scan([str(tmp_path)])], os.listdir
    assert names() == ["shop"]

    def refuse(path="."):
        raise PermissionError
    monkeypatch.setattr(gitinfo.os, "listdir", refuse)
    assert names() == ["shop"]
    monkeypatch.setattr(gitinfo.os, "listdir", real)
    (tmp_path / "shop" / ".git").rmdir()
    assert names() == [] and gitinfo.scan([str(tmp_path / "none")]) == []


@pytest.mark.parametrize("error", [errno.ETIMEDOUT, errno.EIO, errno.ESTALE])
def test_a_drive_that_gives_an_error_is_not_an_answer_either(dead_disk, error):
    cfg, back, main, _ = dead_disk
    back.error = error
    back.set()
    b = StateBuilder(cfg)
    b.stats.collect()
    assert not b.stats.files and not b.stats.book.logs and b.leave.listing(b.get(0))
    back.error = 0
    b.stats.collect()
    assert [r["key"] for r in b.stats.files.values()] == [main]


def test_no_permission_is_an_answer(dead_disk):
    cfg, back, _, tree = dead_disk
    back.error = errno.EACCES                                                     # you said no: then the folder of the log is all we have
    back.set()
    s = StateBuilder(cfg).stats
    s.collect()
    assert [r["key"] for r in s.files.values()] == [tree]


def test_a_worktree_file_we_may_not_read_is_no_answer(tmp_path, monkeypatch):
    monkeypatch.setattr(patience, "_known", {}), monkeypatch.setattr(gitinfo, "_refused", {})
    main, tree = tmp_path / "shop", tmp_path / "trees" / "fix"
    (main / ".git" / "worktrees" / "fix").mkdir(parents=True), (tree / "src").mkdir(parents=True)
    (tree / ".git").write_text(f"gitdir: {main}/.git/worktrees/fix\n")
    here = str(tree / "src")

    def refuse(*a, **kw):
        raise PermissionError
    monkeypatch.setattr(gitinfo, "open", refuse, raising=False)
    with pytest.raises(gitinfo.NotYet):
        gitinfo.find_root(here, sure=True)
    assert gitinfo.find_root(here) == str(tree)                                   # on screen a guess will do
    monkeypatch.setattr(gitinfo.time, "monotonic", lambda real=time.monotonic: real() + 90000)
    assert gitinfo.find_root(here, sure=True) == str(tree)                        # refused for a day: better there than lost
    monkeypatch.setattr(gitinfo, "open", open)
    assert gitinfo.find_root(here, sure=True) == str(main)
    monkeypatch.setattr(gitinfo, "open", refuse)
    assert gitinfo.find_root(here, sure=True) == gitinfo.find_root(here) == str(main)      # what we knew stays
