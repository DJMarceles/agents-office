"""The iPhone widget: only numbers and, if you allow it, names of projects that wait for you."""
import json
import os

from office import i18n
from office.config import load_config
from office.widget import Waiting, Widget, install, names_allowed, summary

NOW = 1_800_000_000.0


def agent(i, status, kind="claude", project="Secret project", ago=60, **kw):
    return {"id": i, "kind": kind, "name": f"{kind} · {project}", "project_name": project, "status": status, "last_t": NOW - ago, "place": "mac",
            "target": "secret.txt", "reason": "secret reason", "source_file": "~/secret", **kw}


def state(*agents, bots=(), now=NOW, **kw):
    return {"now": now, "agents": list(agents), "offstage": [], "bots": list(bots),
            "stats": {"days": [{"day": f"2027-01-{d:02}", "hours": d * 1.0, "commits": 3} for d in range(1, 16)], "projects": [{"name": "Secret project"}]}, **kw}


def test_only_waiting_projects_by_name_and_nothing_else_leaks():
    st = state(agent("a", "waiting", project="Bakery"), agent("b", "active"), agent("c", "idle", "codex"), costs=12345)
    out = summary(st, Waiting().update(st, {"a", "b"}), True)
    text = json.dumps(out)
    assert out["waiting_for"] == [{"name": "Bakery", "since": int(NOW - 60)}]
    assert (out["working"], out["waiting"], out["paused"]) == (1, 1, 1)
    assert out["who"]["claude"] == [1, 1, 0] and out["who"]["codex"] == [0, 0, 1]
    assert out["hours"]["today"] == 15 and len(out["hours"]["days"]) == 7
    assert "ecret" not in text and "12345" not in text and "commits" not in text
    assert set(out) == {"v", "t", "working", "waiting", "paused", "who", "oldest", "hours", "waiting_for", "accent", "lang", "texts"}


def test_names_off_leaves_only_counts():
    st = state(agent("a", "waiting", project="Bakery"))
    out = summary(st, Waiting().update(st, {"a"}), False)
    assert out["waiting_for"] == [] and out["waiting"] == 1 and "Bakery" not in json.dumps(out)


def test_waiting_stays_until_you_respond():
    w = Waiting()
    w.update(state(agent("a", "waiting")), {"a"})
    later = state(agent("a", "idle", ago=1800))
    out = summary(later, w.update(later, {"a"}), True)          # office: on a break. Phone: still waiting
    assert (out["waiting"], out["paused"]) == (1, 0)
    assert w.update(state(), {"a"}) and not w.update(state(), set())   # not shown but the process lives; then closed
    w.update(state(agent("a", "waiting")), {"a"})
    assert not w.update(state(agent("a", "active")), {"a"})     # you answered
    w.update(state(agent("a", "waiting")), {"a"})
    assert not w.update(state(agent("a", "idle"), now=NOW + 4 * 3600), {"a"})   # too long ago


def test_same_project_once_longest_first():
    st = state(agent("a", "waiting", project="B", ago=50), agent("b", "waiting", "codex", "B", ago=90), agent("c", "waiting", project="A", ago=300))
    out = summary(st, Waiting().update(st, set("abc")), True)
    assert [p["name"] for p in out["waiting_for"]] == ["A", "B"] and out["waiting"] == 3 and out["oldest"] == int(NOW - 300)


def test_bots_count_under_their_own_kind():
    st = state(bots=[agent("bot-dots", "waiting", "bot", None, name="Dots"), agent("bot-grok", "active", "bot", None, name="Grok Bot")])
    st["bots"][0]["name"] = "Dots"
    out = summary(st, Waiting().update(st, {"bot-dots"}), True)
    assert out["who"]["dots"] == [1, 0, 0] and out["who"]["grok"] == [0, 1, 0]


def test_switch_from_the_phone(tmp_path):
    d = str(tmp_path)
    assert names_allowed(d)
    for text, want in (('{"names": false}', False), ('{"names": true}', True), ("broken", False), ("[]", False), ("{}", False)):
        (tmp_path / "choice.json").write_text(text)
        assert names_allowed(d) is want
    (tmp_path / "choice.json").unlink()
    (tmp_path / ".choice.json.icloud").write_text("")
    assert not names_allowed(d)


class Builder:
    def __init__(self, st):
        self.st, self.priv = st, {"agents": {"a": {"pid": 5}}}

    def get(self):
        return self.st


def test_writes_only_when_something_changed(tmp_path):
    b = Builder(state(agent("a", "waiting", project="Bakery")))
    w = Widget({"iphone_widget": True, "widget_dir": str(tmp_path / "Agents Office")}, b)
    assert w.write() and not w.write()
    assert json.loads((tmp_path / "Agents Office" / "status.json").read_text())["waiting_for"][0]["name"] == "Bakery"
    (tmp_path / "Agents Office" / "choice.json").write_text('{"names": false}')
    assert w.write() and "Bakery" not in (tmp_path / "Agents Office" / "status.json").read_text()
    b.st = state(agent("a", "active"))
    assert w.write()
    assert os.listdir(tmp_path / "Agents Office").count("status.json.tmp") == 0


def test_without_scriptable_or_setting_nothing_happens(tmp_path):
    b = Builder(state(agent("a", "waiting")))
    assert not Widget({"iphone_widget": True, "widget_dir": str(tmp_path / "gone" / "Agents Office")}, b).write() and not os.path.exists(tmp_path / "gone")
    (tmp_path / "Agents Office").mkdir()
    off = Widget({"widget_dir": str(tmp_path / "Agents Office")}, b)
    assert not off.write() and off.status == "off" and not os.listdir(tmp_path / "Agents Office")     # off by default
    assert load_config(path="none")["iphone_widget"] is False


def test_speaks_the_language_of_the_office():
    st = state(agent("a", "active"))
    try:
        i18n.set_language("nl")
        out = summary(st, [], True)
        assert out["lang"] == "nl" and out["texts"]["All running"] == "Alles loopt" and len(out["texts"]) > 30
    finally:
        i18n.set_language("en")
    assert summary(st, [], True)["texts"] == {}


def test_places_script_and_pictures_once_and_keeps_your_icon(tmp_path):
    folder = str(tmp_path / "Agents Office")
    n = install(folder)
    script = tmp_path / "Agents Office.js"
    assert n == 1 + len(os.listdir(tmp_path / "Agents Office" / "images")) and n > 20 and install(folder) == 0
    lines = script.read_text().split("\n")
    script.write_text("\n".join(lines[:2] + ["// icon-color: blue; icon-glyph: magic;"] + lines[3:]))
    assert install(folder) == 0 and "blue" in script.read_text()
    script.write_text(script.read_text() + "old")
    assert install(folder) == 1 and not script.read_text().endswith("old")
