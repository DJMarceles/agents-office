"""Privacy mode: not a single real name may get through."""
import json
import os
import shutil
import subprocess

import pytest

MASK = os.path.join(os.path.dirname(__file__), "..", "web", "js", "mask.js")


def mask(data):
    code = f"import('data:text/javascript,' + encodeURIComponent(require('fs').readFileSync({json.dumps(MASK)}, 'utf8'))).then((m) => console.log(JSON.stringify(m.mask({json.dumps(data)}))))"
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True, timeout=30).stdout)


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_replaces_names_and_keeps_counts():
    out = mask({
        "counts": {"active": 2}, "rooms": [{"id": "p-0a1b", "name": "secretproject", "path": "~/x/secretproject", "branch": "secret/branch", "active": 2}],
        "agents": [{"id": "claude-1", "kind": "claude", "name": "Claude · secretproject", "project": "p-0a1b", "project_name": "secretproject",
                    "status": "active", "activity": "coding", "target": "src/secret.ts", "new_field": "secret", "events": [{"label": "Edits", "target": "secret.ts"}]}],
        "offstage": [{"id": "claude-2", "kind": "claude", "project": "p-0a1b", "project_name": "secretproject", "status": "active", "target": "secret"}],
        "bots": [{"id": "bot-muse", "kind": "bot", "name": "Muse", "project_name": "secretproject", "status": "active", "target": "secretproject"}],
    })
    assert "secret" not in json.dumps(out)
    assert out["counts"]["active"] == 2 and out["agents"][0]["status"] == "active" and out["agents"][0]["activity"] == "coding"
    assert out["rooms"][0]["name"] == out["agents"][0]["project_name"] == out["offstage"][0]["project_name"] == "Project 1"
    assert out["bots"][0]["name"] == "Muse"


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_a_new_project_name_never_shows():
    row = {"id": "p-0a1b", "name": "New secret name", "folder": "secretfolder", "own": True, "space": "studio", "part": "Clients", "d7": {"hours": 2}}
    out = mask({"rooms": [{"id": "p-0a1b", "name": "New secret name", "studio": True, "path": "~/secretfolder"}],
                "agents": [{"id": "claude-1", "kind": "claude", "project": "p-0a1b", "project_name": "New secret name", "reported": "secretfolder"}], "stats": {"projects": [row], "part_names": ["Clients"]}})
    assert "secret" not in json.dumps(out).lower()
    assert out["rooms"][0]["studio"] is True and out["rooms"][0]["name"] == out["stats"]["projects"][0]["name"] == "Project 1"


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_leave_list_gives_nothing_away():
    out = mask({"present": 3, "rows": [{"id": "p-0a1b", "name": "secretproject", "status": "leave", "path": "~/secret", "link": "https://claude.ai/code/secret", "how": "cloud", "dirty": 2,
                                        "sessions": [{"id": "claude-1", "kind": "claude", "how": "cloud", "link": "https://claude.ai/code/secret"}]}],
                "links": [{"id": "l-1", "name": "secret chat", "link": "https://claude.ai/secret", "status": "own"}], "bots": [{"id": "bot-dots", "kind": "bot", "name": "Dots", "last": 5}],
                "blocked": ["/Volumes/secret"]})
    assert "secret" not in json.dumps(out)
    assert (out["rows"][0]["status"], out["rows"][0]["dirty"], out["present"], out["bots"][0]["name"]) == ("leave", 2, 3, "Dots")


def test_hours_page_reads_privacy_mode_the_way_the_office_writes_it():
    web = os.path.join(os.path.dirname(__file__), "..", "web")
    with open(os.path.join(web, "app.js"), encoding="utf-8") as a, open(os.path.join(web, "js", "hours.js"), encoding="utf-8") as h:
        office, hours = a.read(), h.read()
    assert 'localStorage.setItem(k, v ? "1" : "0")' in office and 'remember("office.mask", on)' in office
    assert 'localStorage.getItem("office.mask") === "1"' in hours and 'addEventListener("storage"' in hours


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_a_project_on_leave_keeps_the_way_to_come_back():
    row = {"id": "p-0a1b", "name": "secretproject", "path": "~/secretproject", "missing": True, "how": "cloud", "link": "secret", "sessions": [{"id": "s-1", "how": "resume"}]}
    out = mask({"projects": [row]})
    assert out["projects"][0]["how"] == "cloud" and out["projects"][0]["sessions"][0]["how"] == "resume" and "secret" not in json.dumps(out)
