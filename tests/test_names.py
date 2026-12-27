"""Your own project names: the same name everywhere, while the hours stay with the folder."""
import datetime as dt
import json
import os
import time
import urllib.error
import urllib.request

import pytest

from office import state, stats
from office.names import NameBook, codex_names
from office.state import StateBuilder, project_id
from server import serve_in_thread

DAY = dt.date.today() - dt.timedelta(days=1)
BASE = time.mktime(DAY.timetuple()) + 10 * 3600


@pytest.fixture
def world(tmp_path, monkeypatch):
    monkeypatch.setattr(stats.Stats, "run", lambda self: None)
    state._scan_cache.clear()
    cfg = {"claude_projects_dir": str(tmp_path / "logs"), "codex_sessions_dir": str(tmp_path / "codex" / "sessions"), "project_dirs": [], "bots_dirs": [],
           "stats": True, "stats_file": str(tmp_path / "s.json"), "categories_file": str(tmp_path / "c.json"), "hours_dir": str(tmp_path / "hours"),
           "categories": {"Songs": ["chorus"]}, "studio_words": ["podcast", "=track", "=tracks", "song"], "visible_hours": 9999}

    def log(project, minutes=10):
        f = tmp_path / "logs" / project / "a.jsonl"
        f.parent.mkdir(parents=True, exist_ok=True)
        stamp = lambda s: dt.datetime.fromtimestamp(BASE + s, dt.timezone.utc).isoformat().replace("+00:00", "Z")  # noqa: E731
        recs = [{"type": "user", "timestamp": stamp(i * 60), "message": {"role": "user", "content": "x"}} for i in range(minutes)]
        f.write_text("".join(json.dumps({**r, "cwd": f"/w/{project}", "sessionId": project}) + "\n" for r in recs))
        state._scan_cache.clear()

    def codex(data):
        (tmp_path / "codex").mkdir(exist_ok=True)
        (tmp_path / "codex" / ".codex-global-state.json").write_text(json.dumps(data) if not isinstance(data, str) else data)

    def make():
        b = StateBuilder(cfg)
        b.stats.collect()
        return b
    yield cfg, log, codex, make
    state._names = state._studio = None


def ask(b, project):
    return b.stats.hours(DAY, DAY, {project_id(f"/w/{project}")})


def test_new_name_everywhere_and_the_hours_stay(world):
    _, log, _, make = world
    log("old-folder")
    b = make()
    before, pid = ask(b, "old-folder"), project_id("/w/old-folder")
    assert b.change(pid, name="  Nice\nname ")
    st, after = b.get(), ask(b, "old-folder")
    assert [r["name"] for r in st["rooms"]] == ["Nice name"] and st["rooms"][0]["id"] == pid and st["agents"][0]["project_name"] == "Nice name"
    row = b.stats.result["projects"][0]
    assert st["board"][0]["name"] == "Nice name" and (row["name"], row["folder"], row["own"]) == ("Nice name", "old-folder", True)
    assert (after["projects"][0]["name"], after["projects"][0]["minutes"]) == ("Nice name", before["projects"][0]["minutes"])
    again = make()                                                          # after a restart
    assert ask(again, "old-folder")["projects"][0]["name"] == "Nice name"
    assert again.change(pid, name="") and ask(again, "old-folder")["projects"][0]["name"] == "old-folder"


def test_name_from_codex_and_your_own_name_wins(world):
    _, log, codex, make = world
    log("folder-a")
    codex({"electron-workspace-root-labels": {"/w/folder-a": "From Codex"}})
    b = make()
    assert b.get()["rooms"][0]["name"] == "From Codex"
    codex({"local-projects": {"x": {"name": "Newer from Codex", "rootPaths": ["/w/folder-a"]}}})
    b.names._looked = 0
    assert b.get(0)["rooms"][0]["name"] == "Newer from Codex"
    codex("{half")                                                          # Codex is writing: the previous name stays
    b.names._looked = 0
    assert b.get(0)["rooms"][0]["name"] == "Newer from Codex"
    b.change(project_id("/w/folder-a"), name="Chosen here")
    assert b.get()["rooms"][0]["name"] == "Chosen here"


@pytest.mark.parametrize("data", [None, [], {"local-projects": 3}, {"electron-workspace-root-labels": {"/a": 5, "rel": "x", "/b": " "}},
                                  {"local-projects": {"x": None, "y": {"name": "two folders", "rootPaths": ["/a", "/b"]}}}])
def test_unknown_shape_from_codex_gives_nothing(data):
    assert codex_names(data) == {}


def test_cloud_work_stays_linked_to_the_folder(world, monkeypatch):
    _, log, _, make = world
    log("webshop")
    b = make()
    b.change(project_id("/w/webshop"), name="The corner shop")
    now = time.time()
    for said in ("webshop", "the corner shop"):
        cloud = [{"id": "cloud-1", "kind": "claude", "role": "builder", "name": "Claude", "project_name": said, "status": "active", "place": "cloud", "sub": False, "tool": None,
                  "target": "", "open_since": None, "last_t": now, "events": [], "activity": "coding"}]
        monkeypatch.setattr(state.external, "cloud_agents", lambda *a, cloud=cloud: [dict(c) for c in cloud])
        st = b.get(0)
        assert [r["name"] for r in st["rooms"]] == ["The corner shop"] and st["rooms"][0]["active"] == 1


def test_music_is_recognised_and_your_own_choice_wins(world):
    _, log, _, make = world
    names = {"podcast-mix": True, "new-tracks": True, "track": True, "tracker": False, "tracking-app": False, "chorus": True, "client": False}
    for n in names:
        log(n)
    b = make()
    assert {r["name"]: r["studio"] for r in b.get()["rooms"]}.items() <= names.items()
    assert {n: b.studio(f"/w/{n}") for n in names} == names                 # chorus through the name of its category
    pid = project_id("/w/client")
    assert b.change(pid, space="studio") and b.studio("/w/client") and b.change(project_id("/w/podcast-mix"), space="office") and not b.studio("/w/podcast-mix")
    b = make()                                                              # after a restart
    assert b.studio("/w/client") and b.change(pid, space="") and not b.studio("/w/client")
    assert not b.change(pid, space="pool") and not b.change("../x", name="a")
    b.change(pid, name="Autumn tracks")
    assert b.studio("/w/client")


def test_a_damaged_names_file_is_kept(tmp_path):
    (tmp_path / "projects.json").write_text("{broken")
    book = NameBook({"hours_dir": str(tmp_path)}, project_id)
    assert book.set_name("p-0123456789", "a" * 200) and any(".broken-" in f for f in os.listdir(tmp_path))
    assert len(json.loads((tmp_path / "projects.json").read_text())["names"]["p-0123456789"]) == 60


def test_changing_a_name_through_the_server(world):
    cfg, log, _, _ = world
    log("folder-a")
    srv, _t = serve_in_thread(cfg, port=0)
    url = f"http://127.0.0.1:{srv.server_address[1]}"

    def post(body, origin=url, path="/api/project"):
        r = urllib.request.Request(url + path, json.dumps(body).encode(), {"Origin": origin, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(r, timeout=5) as x:
                return x.status
        except urllib.error.HTTPError as e:
            return e.code
    try:
        pid = project_id("/w/folder-a")
        assert post({"project": pid, "name": "On screen"}) == 200 and state.project_name("/w/folder-a") == "On screen"
        assert post({"project": pid, "space": "studio"}) == 200 and state.is_studio("/w/folder-a")
        assert [post({"project": pid, "name": "x"}, "http://evil.example"), post({"project": "x", "name": "x"}), post({"project": pid}), post([])] == [403, 400, 400, 404]
        assert post({"group": "name:x", "project": pid}, path="/api/cloud-link") == 400
        assert state.project_name("/w/folder-a") == "On screen"
    finally:
        srv.shutdown()
        srv.server_close()


def test_a_names_file_that_cannot_be_read_is_left_alone(tmp_path, monkeypatch):
    file, pid, refuse = tmp_path / "projects.json", "p-0123456789", [True]
    file.write_text(json.dumps({"names": {pid: "Bakery"}, "spaces": {}}))
    real = open

    def no_permission(path, *a, **kw):
        if refuse[0] and str(path) == str(file):
            raise PermissionError
        return real(path, *a, **kw)
    monkeypatch.setattr("builtins.open", no_permission)
    book = NameBook({"hours_dir": str(tmp_path)}, lambda key: pid)
    assert book.name("/w/x") == "" and os.listdir(tmp_path) == ["projects.json"]
    with pytest.raises(OSError):
        book.set_name("p-aaaaaaaaaa", "New")                               # saving now would wipe the other names
    refuse[0] = False
    book._again = 0
    assert book.name("/w/x") == "Bakery"                                   # back by itself, without a restart
    assert book.set_name("p-aaaaaaaaaa", "New") and json.loads(file.read_text())["names"] == {pid: "Bakery", "p-aaaaaaaaaa": "New"}


def test_a_name_that_is_not_saved_is_not_shown(tmp_path, monkeypatch):
    pid = "p-0123456789"
    book = NameBook({"hours_dir": str(tmp_path)}, lambda key: pid)
    assert book.set_name(pid, "Bakery") and book.set_space(pid, "studio")

    def full(*_a):
        raise OSError("disk full")
    with monkeypatch.context() as m:
        m.setattr("office.names.os.replace", full)
        for change in (lambda: book.set_name(pid, "Other"), lambda: book.set_name(pid, ""), lambda: book.set_space(pid, "office")):
            with pytest.raises(OSError):
                change()
    assert (book.name("/w/x"), book.space("/w/x")) == ("Bakery", "studio")
