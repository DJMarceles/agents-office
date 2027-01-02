"""The search field above the list of agents: active agents first, what is on leave apart from them."""
import json
import os
import shutil
import subprocess

import pytest

from conftest import ROOT

LIST = "file://" + os.path.join(ROOT, "web", "js", "list.js")
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs node")
AGENTS = [{"id": "a1", "kind": "claude", "status": "active", "activity": "coding", "project_name": "web shop", "last_t": 90},
          {"id": "a2", "kind": "codex", "status": "idle", "activity": "idle", "project_name": "web shop", "place": "cloud", "last_t": 80},
          {"id": "a3", "kind": "codex", "status": "waiting", "activity": "waiting", "project_name": "garden", "last_t": 70}]
AWAY = [{"id": "p1", "name": "web shop", "who": "Claude", "status": "leave", "quiet": ""}, {"id": "p2", "name": "old web shop", "who": "Codex", "status": "holiday", "quiet": "8 days quiet"}]


def search(find, rows=AWAY, state="ok"):
    st = {"now": 100, "counts": {"hidden": 0}, "agents": AGENTS, "bots": [], "board": [{"id": "p1"}]}      # p1 came back to the office after the list was fetched
    code = f"""const m = await import({json.dumps(LIST)}); const d = m.listData({json.dumps(st)}, {{}}, {json.dumps({"state": state, "rows": rows})});
      const h = m.listHtml(d, "", {json.dumps(find)}), all = (r) => [...h.matchAll(r)].map((x) => x[1]);
      console.log(JSON.stringify({{ agents: all(/data-agent="(.*?)"/g), away: all(/data-leave="(.*?)"/g), html: h }}));"""
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, check=True, timeout=30).stdout)


def test_search_keeps_active_and_away_apart():
    assert search("") | {"html": ""} == {"agents": ["a1", "a3", "a2"], "away": [], "html": ""}
    assert search("WEB") | {"html": ""} == {"agents": ["a1", "a2"], "away": ["old web shop"], "html": ""}
    assert search("shop codex")["agents"] == ["a2"] and search("cloud")["agents"] == ["a2"]
    out = search("holiday")
    assert out["agents"] == [] and out["away"] == ["old web shop"] and "At work" not in out["html"]


def test_search_says_what_it_does_not_know():
    assert "Nothing found" in search("zzz")["html"]
    for state in ("busy", "failed", "counting"):
        out = search("zzz", [], state)["html"]
        assert "Nothing found" not in out and "role=\"status\"" in out


def test_long_result_is_cut_and_names_are_escaped():
    out = search("x", [{"id": f"q{i}", "name": f'x"<b>{i}', "who": "", "status": "auto", "quiet": ""} for i in range(15)])
    assert len(out["away"]) == 13 and out["away"][-1] == "x" and "See 3 more" in out["html"] and "<b>0" not in out["html"]
