"""Hours overview for a client: precise, never double, kept for good and without names of other projects."""
import datetime as dt
import json
import os
import shutil
import subprocess
import time

import pytest

from office import state, stats
from office.state import discover_files, project_id, project_key, project_name

DAY = dt.date.today() - dt.timedelta(days=3)
BASE = time.mktime(DAY.timetuple()) + 10 * 3600


@pytest.fixture
def world(tmp_path):
    state._scan_cache.clear()
    cfg = {"claude_projects_dir": str(tmp_path / "logs"), "codex_sessions_dir": str(tmp_path / "codex" / "sessions"), "project_dirs": [],
           "stats_file": str(tmp_path / "s.json"), "categories_file": "", "categories": {}, "hours_dir": str(tmp_path / "hours")}

    def ts(sec):
        return dt.datetime.fromtimestamp(BASE + sec, dt.timezone.utc).isoformat().replace("+00:00", "Z")

    def claude(name, recs, project="client-a", mode="w"):
        f = tmp_path / "logs" / project / (name + ".jsonl")
        f.parent.mkdir(parents=True, exist_ok=True)
        kinds = {
            "typed": {"type": "user", "message": {"role": "user", "content": "SECRET"}},
            "tool": {"type": "assistant", "message": {"role": "assistant", "content": [{"type": "tool_use", "name": "Bash"}]}},
            "parked": {"type": "assistant", "message": {"role": "assistant", "content": [{"type": "tool_use", "name": "Task"}]}},
            "result": {"type": "user", "message": {"role": "user", "content": [{"type": "tool_result", "content": "x"}]}},
            "done": {"type": "assistant", "message": {"role": "assistant", "stop_reason": "end_turn", "content": [{"type": "text", "text": "ok"}]}},
            "sys": {"type": "system"}}
        with open(f, mode) as fh:
            for sec, kind in recs:
                fh.write(json.dumps({**kinds[kind], "cwd": f"/w/{project}", "timestamp": ts(sec)}) + "\n")
        state._scan_cache.clear()
        return f

    def make():
        s = stats.Stats(cfg, discover_files, project_key, project_name, project_id)
        s.collect()
        return s

    def ask(s, *projects, first=DAY, last=DAY):
        r = s.hours(first, last, {project_id(f"/w/{p}") for p in projects})
        return r, {p["name"]: p["minutes"] for p in r["projects"]}
    return cfg, claude, make, ask, ts


def test_precise_time_without_waiting_and_silences(world):
    _, claude, make, ask, _ = world
    claude("a", [(0, "typed"), (60, "tool"), (660, "result"), (720, "done"), (721, "sys"),       # 12 min, the 10 min tool counts
                 (900, "typed"), (960, "done"),                                                # 3 min waiting for you does not count; 1 min
                 (5000, "typed"), (5060, "parked"), (5600, "result"), (5660, "done")])             # waiting for another agent does not count; 2 min
    claude("loose", [(0, "sys")], project="client-b")
    _, m = ask(make())
    assert m == {"client-a": 15}


def test_parallel_agents_add_up_but_elapsed_time_does_not(world):
    _, claude, make, ask, _ = world
    for n in ("a", "b", "c"):
        claude(n, [(ord(n) - 97 + 0.001 * ord(n), "typed"), (60, "tool"), (1200, "done")])
    r, m = ask(make(), "client-a")
    assert m["client-a"] == 60 and r["elapsed"] == 20


def test_copied_session_counts_once(world):
    _, claude, make, ask, _ = world
    start = [(0, "typed"), (60, "tool"), (600, "done")]
    claude("a", start)
    claude("copy", start + [(2000, "typed"), (2060, "tool"), (2600, "done")])
    r, m = ask(make(), "client-a")
    assert m["client-a"] == 20 and r["elapsed"] == 20


def test_hours_stay_when_the_log_is_deleted_or_shortened(world):
    cfg, claude, make, ask, _ = world
    f = claude("a", [(0, "typed"), (60, "tool"), (600, "done")])
    g = claude("b", [(0.5, "typed"), (60, "tool"), (600, "done")], project="client-b")
    make()
    os.remove(f)
    claude("b", [(4000, "typed"), (4300, "done")], project="client-b")
    assert os.path.exists(g)
    s = make()
    assert ask(s)[1] == {"client-a": 10, "client-b": 15}
    assert ask(make())[1] == {"client-a": 10, "client-b": 15}      # another restart: nothing double
    saved = "".join(open(os.path.join(cfg["hours_dir"], n)).read() for n in os.listdir(cfg["hours_dir"]) if n.endswith(".json"))
    assert "SECRET" not in saved


def test_growing_log_and_damaged_file(world):
    cfg, claude, make, ask, _ = world
    claude("a", [(0, "typed"), (60, "tool")])
    s = make()
    claude("a", [(600, "result"), (660, "done")], mode="a")
    s.collect()
    assert ask(s)[1] == {"client-a": 11}
    month = os.path.join(cfg["hours_dir"], DAY.strftime("%Y-%m") + ".json")
    open(month, "w").write("{half")
    s = make()
    assert ask(s)[1] == {"client-a": 11}                           # filled again from the log
    assert any(".broken-" in n for n in os.listdir(cfg["hours_dir"]))


def test_damaged_month_of_a_log_that_spans_two_months(world):
    cfg, claude, make, ask, _ = world
    first = DAY - dt.timedelta(days=40)
    claude("long", [(-40 * 86400, "typed"), (-40 * 86400 + 240, "done"), (0, "typed"), (240, "done")])
    make()
    open(os.path.join(cfg["hours_dir"], DAY.strftime("%Y-%m") + ".json"), "w").write("{half")
    assert ask(make(), first=first)[1] == {"client-a": 8}


def test_codex_archive_does_not_count_double(world, tmp_path):
    _, _, make, ask, ts = world
    f = tmp_path / "codex" / "sessions" / "rollout-x.jsonl"
    f.parent.mkdir(parents=True)
    rows = [("session_meta", {"cwd": "/w/client-a", "source": "cli"}, 0), ("event_msg", {"type": "task_started"}, 1), ("event_msg", {"type": "user_message"}, 2),
            ("response_item", {"type": "function_call", "name": "exec"}, 60), ("event_msg", {"type": "task_complete"}, 600),
            ("event_msg", {"type": "task_started"}, 800), ("event_msg", {"type": "task_complete"}, 860)]
    f.write_text("".join(json.dumps({"timestamp": ts(t), "type": k, "payload": p}) + "\n" for k, p, t in rows))
    s = make()
    assert ask(s)[1] == {"client-a": 11}
    archive = tmp_path / "codex" / "archived_sessions"
    archive.mkdir()
    f.rename(archive / f.name)
    state._scan_cache.clear()
    s.collect()
    assert ask(s)[1] == {"client-a": 11} and len(s.files) == 1
    assert ask(make())[1] == {"client-a": 11}


def test_midnight_and_sums(world):
    _, claude, make, ask, _ = world
    claude("a", [(14 * 3600 - 600, "typed"), (14 * 3600 - 590, "tool"), (14 * 3600 + 300, "done")])
    s = make()
    r, m = ask(s, "client-a", last=DAY + dt.timedelta(1))
    assert m["client-a"] == 15 and [(x["day"], x["minutes"]) for x in r["rows"]] == [(DAY.isoformat(), 10), ((DAY + dt.timedelta(1)).isoformat(), 5)]
    assert ask(s)[1]["client-a"] == 10


def test_own_time_is_divided_and_only_chosen_projects(world):
    _, claude, make, ask, _ = world
    claude("a", [(0, "typed"), (60, "done")])
    claude("b", [(1, "typed"), (61, "done")], project="other-secret")
    r, _ = ask(make(), "client-a")
    assert [p["own"] for p in r["projects"]] == [5, 5]            # the same block of 10 minutes, not billed twice
    assert {x["id"] for x in r["rows"]} == {project_id("/w/client-a")} and r["elapsed"] == 1


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
@pytest.mark.parametrize("comma", [True, False])
def test_amounts_and_csv(comma):
    calc = os.path.join(os.path.dirname(__file__), "..", "web", "js", "hours-calc.js")
    code = """import(require('url').pathToFileURL(%s)).then((m) => {
      const p = [{ id: 'a', name: '=HYPERLINK("x")', minutes: 100, own: 10 }, { id: 'b', name: 'B;v,w', minutes: 20, own: 0 }], o = { rate: 85, own: true, ownRate: 100, vat: 21 };
      console.log(JSON.stringify({ s: m.summary(p, o), r: ['1.250,50', '1,250.50', '85', '-5', '1.250', '1,250', ''].map((x) => m.parseRate(x, %s)),
        c: m.csv(p, [{ day: '2026-12-01', id: 'a', minutes: 100, own: 10 }], o, { from: 'x', to: 'y' }, %s), k: m.clock(605) })) })""" % (json.dumps(calc), *[json.dumps(comma)] * 2)
    d = json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True, timeout=30).stdout)
    assert d["s"]["amount"] == 14167 + 1667 + 2833 and d["s"]["vat"] == 3920 and d["s"]["total"] == d["s"]["amount"] + 3920
    assert d["r"] == [1250.5, 1250.5, 85, 0, *([1250, 1.25] if comma else [1.25, 1250]), 0] and d["k"] == "10:05"
    name, other = "\"'=HYPERLINK(\"\"x\"\")\"", '"B;v,w"'
    want = [f"{name};100;1,67;10;0,17;158,34", f"{other};20;0,33", "Total;120;2,00"] if comma else [f"{name},100,1.67,10,0.17,158.34", f"{other},20,0.33", "Total,120,2.00"]
    assert all(w in d["c"] for w in want), d["c"]


def test_old_logs_do_not_prove_that_nothing_was_deleted(world):
    _, claude, make, _, _ = world
    claude("a", [(-60 * 86400, "typed"), (-60 * 86400 + 60, "done")])
    assert make().book.meta["since"] == {"claude": (dt.date.today() - dt.timedelta(29)).isoformat()}


def test_cloud_work_stands_apart_from_measured_hours(world):
    _, claude, make, ask, _ = world
    claude("a", [(0, "typed"), (60, "tool"), (600, "done")])
    s, ms = make(), int(BASE * 1000)
    s.clouds.take([{"id": "s1:", "a": ms, "b": ms + 1800_000, "project": "Client-A"}, {"id": "s2:", "a": ms, "b": ms + 600_000, "project": "cloud-only"},
                   {"id": "s3:", "a": ms, "b": ms + 300_000, "project": ""}], ms)
    r, m = ask(s, "client-a")
    p = {x["name"]: x for x in r["projects"]}
    assert m == {"client-a": 10, "cloud-only": 0} and (p["client-a"]["cloud"], p["cloud-only"]["cloud"]) == (30, 10)
    assert r["elapsed"] == 10 and sum(x["minutes"] for x in r["rows"]) == 10
    assert s.clouds.choose("session:s3", project_id("/w/client-a"))
    assert {x["name"]: x["cloud"] for x in ask(s, "client-a")[0]["projects"]}["client-a"] == 35


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_cloud_line_only_on_request():
    calc = os.path.join(os.path.dirname(__file__), "..", "web", "js", "hours-calc.js")
    code = """import(require('url').pathToFileURL(%s)).then((m) => { const p = [{ id: 'a', name: 'A', minutes: 60, own: 0, cloud: 30 }, { id: 'b', name: 'B', minutes: 0, own: 0, cloud: 0 }], f = { from: 'x', to: 'y' };
      const o = { rate: 100, vat: 21 }; console.log(JSON.stringify([m.summary(p, o), m.summary(p, { ...o, cloud: true }), m.csv(p, [], o, f, true), m.csv(p, [], { ...o, cloud: true }, f, true)])); })""" % json.dumps(calc)
    off, on, csv_off, csv_on = json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True, timeout=30).stdout)
    assert (off["minutes"], off["total"], off["clouds"]) == (60, 12100, []) and "loud" not in csv_off
    assert (on["minutes"], on["amount"], on["cloudMinutes"], on["net"], on["total"]) == (60, 10000, 30, 15000, 18150)
    assert "Total measured;60" in csv_on and "Total cloud work;30;0,50;50,00" in csv_on and "Together;;;150,00" in csv_on


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_days_only_say_what_was_measured():
    calc = os.path.join(os.path.dirname(__file__), "..", "web", "js", "hours-calc.js")
    code = """import(require('url').pathToFileURL(%s)).then((m) => { const day = (d, n) => ({ day: d, minutes: n });
      console.log(JSON.stringify([m.workdays([], true), m.workdays([day('1', 5), day('1', 9), day('2', 0)], true), m.workdays([day('1', 5), day('2', 5)], false), m.workdays([], false)])); })""" % json.dumps(calc)
    only_cloud, mixed, measured, none = json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True, timeout=30).stdout)
    assert only_cloud is None                                       # reported hours next to '0 days with work' would be wrong
    assert mixed == [1, "day with measured work"] and measured == [2, "days with work"] and none == [0, "days with work"]
