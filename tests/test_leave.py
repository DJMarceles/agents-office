"""On leave and on holiday: every project in exactly one place, honest about what is still there, and never a path from the browser."""
import json
import os
import time
import urllib.error
import urllib.request

import pytest

from office import opener, state
from office.events import iso
from office.state import StateBuilder, project_id
from office.stats import Stats
from office.leave import good_link

NOW = time.time()
DAY = 86400


@pytest.fixture
def world(tmp_path, monkeypatch):
    state._scan_cache.clear()
    monkeypatch.setattr(Stats, "run", lambda self: None)       # we count ourselves, without the background thread
    cfg = {"claude_projects_dir": str(tmp_path / "c" / "projects"), "codex_sessions_dir": str(tmp_path / "x" / "sessions"), "project_dirs": [],
           "stats": True, "hours_dir": str(tmp_path / "hours"), "stats_file": str(tmp_path / "s.json"), "categories_file": str(tmp_path / "o.json")}

    def log(project, ago, typed=True, kind="claude", n=1, stop=True, sid=None):
        d = tmp_path / "work" / project
        d.mkdir(parents=True, exist_ok=True)
        sid = sid or f"{abs(hash((project, n))) % 10**8:08d}-1111-2222-3333-444455556666"
        t = [iso(NOW - ago - 60 + 10 * i) for i in range(3)]
        if kind == "claude":
            f = tmp_path / "c" / "projects" / project / f"{sid}.jsonl"
            recs = [{"type": "user", "sessionId": sid, "cwd": str(d), "timestamp": t[0], "message": {"role": "user", "content": "SECRET"}, **({} if typed else {"entrypoint": "sdk-py"})},
                    {"type": "assistant", "sessionId": sid, "cwd": str(d), "timestamp": t[1], "message": {"role": "assistant", "stop_reason": "end_turn" if stop else "tool_use",
                     "content": [{"type": "text", "text": "SECRET"}] if stop else [{"type": "tool_use", "id": "a", "name": "Bash", "input": {"command": "ls"}}]}}]
        else:
            f = tmp_path / "x" / "sessions" / f"rollout-2026-01-01T00-00-00-{sid}.jsonl"
            recs = [{"type": "session_meta", "timestamp": t[0], "payload": {"id": sid, "cwd": str(d), "source": "cli" if typed else "exec"}},
                    {"type": "event_msg", "timestamp": t[1], "payload": {"type": "user_message", "message": "SECRET"}},
                    {"type": "event_msg", "timestamp": t[2], "payload": {"type": "task_complete" if stop else "task_started"}}]
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text("".join(json.dumps(r) + "\n" for r in recs))
        os.utime(f, (NOW - ago, NOW - ago))
        state._scan_cache.clear()
        return d, f, sid

    def build():
        b = StateBuilder(cfg)
        b.stats.collect(NOW)
        return b
    return cfg, log, build


def where(b):
    st = b.get(0)
    b.leave.refresh()
    d = b.leave.listing(st)
    out = {r["name"]: r["status"] for r in d["rows"]}
    here = {p["name"] for p in st["board"]}
    assert not here & set(out) and d["present"] == len(here)
    return {**out, **dict.fromkeys(here, "office")}


def test_every_project_in_exactly_one_place(world):
    _cfg, log, build = world
    log("today", 3600), log("yesterday", 1.2 * DAY), log("six", 6.9 * DAY), log("seven", 7.1 * DAY), log("old", 90 * DAY, kind="codex")
    log("script", 10 * DAY, typed=False), log("codexscript", 2 * DAY, typed=False, kind="codex")
    b = build()
    assert where(b) == {"today": "office", "yesterday": "leave", "six": "leave", "seven": "holiday", "old": "holiday", "script": "auto", "codexscript": "auto"}
    st = b.get(0)
    assert st["leave"] == {"leave": 2, "holiday": 2}
    assert "SECRET" not in json.dumps(b.leave.listing(st))


def test_done_and_back_by_itself(world):
    cfg, log, build = world
    d, _f, _s = log("finished", 9 * DAY)
    b = build()
    pid = project_id(str(d))
    assert b.leave.mark(pid, True) and where(b) == {"finished": "done"}
    assert where(build()) == {"finished": "done"}                                   # kept after a restart
    assert b.leave.mark(pid, False) and where(b) == {"finished": "holiday"}
    b.leave.done[pid] = NOW - 5 * DAY                                          # marked as done, and then worked on after all
    log("finished", 3 * DAY, n=2)
    b.stats.collect(NOW)
    assert where(b) == {"finished": "leave"}
    assert not b.leave.mark("p-0000000000", True) and not b.leave.mark("../x", True) and not b.leave.mark(None, True)


def test_old_work_from_the_hour_book_stays_visible(world):
    _cfg, log, build = world
    d, f, _s = log("cleaned up", 40 * DAY)
    build()
    os.remove(f)
    state._scan_cache.clear()
    b = build()
    b.stats.files.clear()                                                      # as after 31 days
    assert where(b) == {"cleaned up": "holiday"}
    row = b.leave.listing(b.get(0))["rows"][0]
    assert row["how"] == "new" and row["sessions"] == [] and not row["missing"]
    d.rmdir()
    assert b.leave.listing(b.get(0))["rows"][0]["how"] == "gone"


@pytest.fixture
def mac(monkeypatch):
    out = []
    monkeypatch.setattr(opener.sys, "platform", "darwin")
    monkeypatch.setattr(opener, "_run", lambda cmd, timeout=60: out.append(cmd) or "")
    return out


def test_come_back_opens_the_right_thing(world, mac):
    _cfg, log, build = world
    c, _f, csid = log("claudejob", 2 * DAY)
    log("claudejob", 5 * DAY, n=2)
    x, _f, xsid = log("codexjob", 9 * DAY, kind="codex")
    w, wf, _s = log("loggone", 9 * DAY, kind="codex", n=3)
    m, _f, _s = log("foldergone", 9 * DAY)
    b = build()
    os.remove(wf), m.rmdir()
    b.recall(project_id(str(c)))
    assert mac[-1][:3] == ["open", "-a", "Terminal"] and f"claude --resume {csid}" in open(mac[-1][3]).read()
    b.recall(project_id(str(x)))
    assert mac[-1] == ["open", "codex://threads/" + xsid]
    assert "send it yourself" in b.recall(project_id(str(w)))
    assert mac[-1][1].startswith("codex://threads/new?path=%2F") and " " not in mac[-1][1]
    rows = {r["name"]: r for r in b.leave.listing(b.get(0))["rows"]}
    assert [rows[n]["how"] for n in ("claudejob", "codexjob", "loggone", "foldergone")] == ["resume", "codex", "new", "gone"]
    older = rows["claudejob"]["sessions"][1]["id"]
    b.recall(project_id(str(c)), older)
    assert csid not in open(mac[-1][3]).read()
    n = len(mac)
    for bad in ((project_id(str(m)), None), ("p-0000000000", None), ("/etc", None), (project_id(str(c)), "claude-doesnotexist"), (project_id(str(c)), rows["codexjob"]["sessions"][0]["id"])):
        with pytest.raises(opener.OpenError):
            b.recall(*bad)
    assert len(mac) == n


def test_loose_ends_come_first(world):
    _cfg, log, build = world
    log("calm", 2 * DAY), log("halted", 20 * DAY, stop=False)
    rows = build()
    rows = rows.leave.listing(rows.get(0))["rows"]
    assert [(r["name"], r["stopped"]) for r in rows] == [("halted", True), ("calm", False)]


def test_cloud_work_with_the_right_project(world):
    _cfg, log, build = world
    log("both", 20 * DAY)
    b = build()
    ms = lambda ago: int((NOW - ago) * 1000)                                   # noqa: E731
    b.stats.clouds.rows = {"aa:": [[ms(3 * DAY), ms(3 * DAY - 600), "both", "session_01AbCdEfGh23"]], "bb:": [[ms(9 * DAY), ms(9 * DAY - 600), "cloudonly", ""]],
                           "dd:": [[ms(8 * 3600), ms(8 * 3600 - 60), "todaycloud", ""]],
                           "cc:": [[ms(2 * DAY), ms(2 * DAY - 60), "", "session_01ZbCdEfGh23"]]}
    assert where(b) == {"both": "leave", "cloudonly": "holiday", next(n for n in where(b) if n.startswith("Cloud work without a name, ")): "leave", "todaycloud": "just"}
    assert b.get(0)["leave"] == {"leave": 2, "holiday": 1}
    rows = {r["name"]: r for r in b.leave.listing(b.get(0))["rows"]}
    assert (rows["both"]["how"], rows["both"]["link"]) == ("cloud", "https://claude.ai/code/session_01AbCdEfGh23")
    assert rows["cloudonly"]["link"] == "https://claude.ai/code"


def test_bots_stay_known(world):
    _cfg, _log, build = world
    b = build()
    b.leave.note_bots([{"id": "bot-muse", "name": "Muse", "place": "cloud", "last_t": NOW - 3 * DAY}, {"id": "bot-x", "name": "Local", "last_t": NOW}])
    again = build()
    assert again.leave.listing(again.get(0))["bots"] == [{"id": "bot-muse", "kind": "bot", "name": "Muse", "last": NOW - 3 * DAY}]
    assert again.leave.listing({"bots": [{"id": "bot-muse"}]})["bots"] == []


def test_own_links_only_to_the_makers(world):
    for ok in ("https://claude.ai/chat/1", "https://www.meta.ai/x", "https://chatgpt.com/c/1?a=b", "https://grok.com/"):
        assert good_link(ok)
    for bad in ("http://claude.ai/x", "javascript:alert(1)", "https://claude.ai.evil.example/", "https://evil.example" + "@claude.ai/", "https://claude.ai" + "@evil.example/", "https://claude.ai:99/",
                "https://claude.ai\\@evil.example", "https://claude.ai/ x", "https://сlaude.ai/", "", None, 5, "https://claude.ai/" + "a" * 500):
        assert not good_link(bad)
    _cfg, _log, build = world
    b = build()
    assert b.leave.add("Old chat", "https://claude.ai/chat/1") and not b.leave.add("", "https://claude.ai/x") and not b.leave.add("x", "https://evil.example")
    link = build().leave.listing({})["links"][0]
    assert (link["name"], link["status"]) == ("Old chat", "own")
    assert b.leave.mark(link["id"], True) and b.leave.listing({})["links"][0]["status"] == "done"


def test_damaged_file_is_kept(world):
    cfg, _log, build = world
    os.makedirs(cfg["hours_dir"])
    with open(os.path.join(cfg["hours_dir"], "leave.json"), "w") as fh:
        fh.write("{broken")
    build()
    assert any(n.startswith("leave.json.broken-") for n in os.listdir(cfg["hours_dir"]))


def test_through_the_server(world, mac, monkeypatch):
    from server import make_handler
    from http.server import ThreadingHTTPServer
    import threading
    _cfg, log, build = world
    d, _f, _s = log("job", 2 * DAY)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(_cfg, build()))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    host = f"127.0.0.1:{srv.server_address[1]}"

    def call(path, body, origin=None):
        req = urllib.request.Request(f"http://{host}{path}", json.dumps(body).encode(), {"Content-Type": "application/json", "Origin": origin or "http://" + host})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())
    try:
        assert call("/api/leave", {}, "https://evil.example")[0] == 403
        code, data = call("/api/leave", {})
        assert code == 200 and [r["name"] for r in data["rows"]] == ["job"]
        assert call("/api/leave", {"done": project_id(str(d))})[1]["rows"][0]["status"] == "done"
        assert call("/api/leave", {"undo": project_id(str(d))})[1]["rows"][0]["status"] == "leave"
        assert call("/api/leave", {"name": "x", "url": "https://evil.example"})[0] == 400 and call("/api/leave", {"other": 1})[0] == 400
        assert call("/api/open", {"back": project_id(str(d))})[1]["ok"] and len(mac) == 1
        assert not call("/api/open", {"back": "/etc"})[1]["ok"] and len(mac) == 1
    finally:
        srv.shutdown(), srv.server_close()


def test_only_opening_is_not_work(world):
    _cfg, log, build = world
    _d, f, _s = log("just looked", 9 * DAY)
    _d, g, _s = log("looked too", 9 * DAY, kind="codex")
    os.utime(f, (NOW, NOW)), os.utime(g, (NOW, NOW))                           # the app touches the file without a new message
    assert where(build()) == {"just looked": "holiday", "looked too": "holiday"}
