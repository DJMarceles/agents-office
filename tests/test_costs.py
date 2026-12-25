"""Usage and costs: nothing double, the right price on the right day, unknown is never zero, and the book survives deleted logs."""
import datetime as dt
import json
import os
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request

import pytest

from office import state, stats
from office.prices import Prices, clean_settings, model_name
from office.state import discover_files, project_id, project_key, project_name
from office.usage import codex_answer

DAY = dt.date.today() - dt.timedelta(days=3)
BASE = time.mktime(DAY.timetuple()) + 10 * 3600


def ts(sec):
    return dt.datetime.fromtimestamp(BASE + sec, dt.timezone.utc).isoformat().replace("+00:00", "Z")


def answer(sec, mid, out, model="claude-opus-5-6", inp=1000, read=0, w5=0, w60=0, **u):
    return {"type": "assistant", "timestamp": ts(sec), "requestId": "r" + mid, "message": {"id": mid, "role": "assistant", "model": model, "content": [{"type": "text", "text": "SECRET"}],
            "usage": {"input_tokens": inp, "output_tokens": out, "cache_read_input_tokens": read, "cache_creation_input_tokens": w5 + w60,
                      "cache_creation": {"ephemeral_5m_input_tokens": w5, "ephemeral_1h_input_tokens": w60}, **u}}}


def codex(sec, kind, **p):
    return {"timestamp": ts(sec), "type": kind, "payload": p}


def count(inp, cached, out):
    return {"input_tokens": inp, "cached_input_tokens": cached, "output_tokens": out, "reasoning_output_tokens": out // 2, "total_tokens": inp + out}


@pytest.fixture
def world(tmp_path):
    state._scan_cache.clear()
    cfg = {"claude_projects_dir": str(tmp_path / "logs"), "codex_sessions_dir": str(tmp_path / "codex" / "sessions"), "project_dirs": [],
           "stats_file": str(tmp_path / "s.json"), "categories_file": "", "categories": {}, "hours_dir": str(tmp_path / "hours")}

    def log(name, recs, project="client-a", source="claude", mode="w"):
        f = tmp_path / "logs" / project / (name + ".jsonl") if source == "claude" else tmp_path / "codex/sessions/2026/12/20" / f"rollout-{name}.jsonl"
        f.parent.mkdir(parents=True, exist_ok=True)
        with open(f, mode) as fh:
            for r in recs:
                fh.write(json.dumps({"cwd": f"/w/{project}", **r}) + "\n")
        state._scan_cache.clear()
        return f

    def make():
        s = stats.Stats(cfg, discover_files, project_key, project_name, project_id)
        s.collect()
        return s

    def ask(s, *projects, first=DAY, last=DAY):
        r = s.costs.report(first, last, {project_id(f"/w/{p}") for p in projects})
        return r, {(p["name"], m["model"]): m for p in r["projects"] for m in p["models"]}
    return cfg, log, make, ask


START = {"type": "user", "timestamp": ts(0), "message": {"role": "user", "content": "x"}}


def test_claude_counts_every_answer_once(world):
    _, log, make, ask = world
    recs = [START, answer(10, "m1", 5), answer(11, "m1", 400), answer(12, "m1", 400), answer(60, "m2", 100, read=5000, w5=200, w60=300), answer(70, "fake", 9, model="<synthetic>")]
    log("a", recs)
    log("a-resumed", recs + [answer(80, "m3", 50)])      # a resumed session copies the old answers
    s = make()
    m = ask(s, "client-a")[1]["client-a", "claude-opus-5-6"]
    assert (m["n"], m["in"], m["out"], m["read"], m["write"]) == (3, 3000, 550, 5000, 500)
    log("a", [answer(90, "m3", 80), answer(95, "m4", 1)], mode="a")
    s.collect()
    s.collect()
    m = ask(s, "client-a")[1]["client-a", "claude-opus-5-6"]
    assert (m["n"], m["out"]) == (4, 581)               # m3 grew from 50 to 80


def test_codex_old_and_new_format(world):
    _, log, make, ask = world
    log("old", [codex(0, "session_meta", cwd="/w/client-a"), codex(1, "turn_context", model="gpt-6.2-sol", cwd="/w/client-a"), codex(2, "event_msg", type="token_count", info=None),
                codex(3, "event_msg", type="token_count", info={"last_token_usage": count(1000, 600, 50), "total_token_usage": count(1000, 600, 50)}),
                codex(4, "event_msg", type="token_count", info={"last_token_usage": count(1000, 600, 50), "total_token_usage": count(1000, 600, 50)}),
                codex(9, "event_msg", type="token_count", info={"last_token_usage": count(2000, 1500, 70), "total_token_usage": count(3000, 2100, 120)}),
                codex(12, "event_msg", type="token_count", info={"total_token_usage": count(3500, 2300, 130)})], source="codex")
    log("new", [codex(0, "session_meta", cwd="/w/client-b"), codex(1, "turn_context", model="gpt-6.3-astra", cwd="/w/client-b"),
                  codex(3, "token_usage_record", response_id="r1", usage={**count(900, 500, 40), "cache_write_input_tokens": 100}),
                  codex(3, "event_msg", type="token_count", info={"last_token_usage": count(900, 500, 40), "total_token_usage": count(900, 500, 40)})], source="codex", project="client-b")
    m = ask(make(), "client-a", "client-b")[1]
    a, b = m["client-a", "gpt-6.2-sol"], m["client-b", "gpt-6.3-astra"]
    assert (a["n"], a["in"], a["read"], a["out"]) == (3, 400 + 500 + 300, 600 + 1500 + 200, 130)
    assert (b["n"], b["in"], b["read"], b["write"], b["out"]) == (1, 300, 500, 100, 40)


def test_codex_fork_does_not_count_the_history_again():
    st, out = {}, []
    for t, o in ((100, codex(0, "session_meta", forked_from_id="p")), (100.2, codex(0, "turn_context", model="gpt-6.2-sol")),
                 (100.3, codex(0, "event_msg", type="token_count", info={"last_token_usage": count(9000, 0, 900), "total_token_usage": count(9000, 0, 900)})),
                 (130, codex(0, "event_msg", type="token_count", info={"last_token_usage": count(100, 0, 10), "total_token_usage": count(9100, 0, 910)}))):
        a = codex_answer(o, st, "x", t)
        if a:
            out.append(a[3])
    assert out == [(100, 10, 0, 0, 0)]


def test_book_survives_deleted_logs_and_damage(world):
    cfg, log, make, ask = world
    f = log("a", [START, answer(10, "m1", 400), answer(200, "m2", 100)])
    s = make()
    before = ask(s, "client-a")[1]
    s.usage.done(time.time() + 86400)                    # next day: copy updated
    f.unlink()
    os.unlink(cfg["stats_file"])
    state._scan_cache.clear()
    assert ask(make(), "client-a")[1] == before
    s.usage.db.close()
    with open(os.path.join(cfg["hours_dir"], "usage.db"), "wb") as fh:
        fh.write(b"broken" * 500)
    assert ask(make(), "client-a")[1] == before
    assert any(".broken-" in n for n in os.listdir(cfg["hours_dir"]))
    assert b"SECRET" not in open(os.path.join(cfg["hours_dir"], "usage.db"), "rb").read()


def test_same_answer_after_clearing_out_does_not_count_again(world):
    _, log, make, ask = world
    log("a", [START, answer(10, "m1", 400)])
    s = make()
    s.usage.done(time.time() + 70 * 86400)               # separate answers have been cleared out now
    assert s.usage.db.execute("select count(*) from answer").fetchone()[0] == 0
    log("b", [START, answer(10, "m1", 400)])
    s.collect()
    assert ask(s, "client-a")[1]["client-a", "claude-opus-5-6"]["n"] == 1
    assert s.usage.status()["gaps"]                     # off for more than 28 days


def test_busy_book_is_not_broken(world, monkeypatch):
    cfg, log, make, _ = world
    log("a", [START, answer(60, "m1", 400)])
    s = make()
    import sqlite3

    from office import usage
    monkeypatch.setattr(usage, "WAIT", .1)
    s.usage.db.execute("begin exclusive")                # a second office is just writing
    try:
        late = make()
        assert late.usage.db is None
        assert late.costs.report(DAY, DAY, {project_id("/w/client-a")})["projects"][0]["untracked"] > 0   # hours without tokens: costs unknown
    finally:
        s.usage.db.rollback()
    late.usage.tried = 0                                 # a minute later it works again
    late.collect()
    assert late.usage.rows(DAY, DAY)
    assert not any(".broken-" in n for n in os.listdir(cfg["hours_dir"]))
    assert issubclass(sqlite3.OperationalError, sqlite3.DatabaseError)


def row(model, day, fast=0, size=0, **c):
    return {"model": model, "day": day, "fast": fast, "size": size, **{k: c.get(k, 0) for k in ("input", "output", "read", "write5", "write60")}}


def test_price_of_that_day_and_unknown_is_never_zero():
    p, M = Prices({}), 1_000_000
    assert p.dollars(row("claude-sonnet-5-5", "2026-10-06", read=M))[0] == .20
    assert p.dollars(row("claude-sonnet-5-5", "2026-10-07", read=M))[0] == .10
    assert p.dollars(row("gpt-5.6-sol", "2026-09-01", input=M, output=M))[0] == 24
    assert p.dollars(row("claude-opus-5-6", "2026-12-20", input=M))[0] is None        # before the start date
    assert p.dollars(row("mystery-9", "2026-12-22", input=M))[0] is None
    assert p.dollars(row("claude-opus-5-6[1m]", "2026-12-22", fast=1, input=M))[0] == 8
    assert p.dollars(row("gpt-6.2-sol", "2026-12-22", size=2, input=M, output=M))[0] == 19
    assert p.dollars(row("claude-opus-5-6", "2026-12-22", size=2, input=M))[0] == 4     # Claude charges no surcharge
    assert p.dollars(row("claude-sonnet-5-6", "2026-12-22", fast=1, input=M)) == (2, True)
    assert model_name("claude-haiku-4-5-20251001") == "claude-haiku-4-5"
    own = Prices({"prices": [{"model": "claude-opus-5-6", "since": "2026-12-22", "input": 6, "output": 1, "read": 1, "write5": 1, "write60": 1}], "months": {"2026-12": {"rate": .9}}})
    assert own.dollars(row("claude-opus-5-6", "2026-12-21", input=M))[0] == 4 and own.dollars(row("claude-opus-5-6", "2026-12-22", input=M))[0] == 6
    assert own.rate("2026-12") == (.9, True) and own.rate("2027-01") == (.9, False)


@pytest.mark.parametrize("bad", [{}, {"prices": [], "months": {"2026-13": {"rate": 1}}}, {"prices": [], "months": {"2026-12": {"claude": -1}}}, {"prices": [], "months": {"2026-12": {"rate": 0}}},
                                 {"prices": [{"model": "x<b>", "since": "2026-01-01", "input": 1, "output": 1, "read": 1, "write5": 1, "write60": 1}], "months": {}},
                                 {"prices": [{"model": "xx", "since": "2026-01-01", "input": float("nan"), "output": 1, "read": 1, "write5": 1, "write60": 1}], "months": {}}])
def test_nonsense_is_not_saved(bad):
    assert clean_settings(bad) is None


def test_subscription_adds_up_exactly_over_all_projects(world):
    cfg, log, make, ask = world
    log("a", [START, answer(10, "a1", 4000), answer(300, "a2", 100, model="mystery-9")])
    log("b", [START, answer(20, "b1", 1000)], project="client-b")
    s = make()
    month = DAY.isoformat()[:7]
    first, last = DAY.replace(day=1), DAY
    r, m = ask(s, "client-a", "client-b", first=first, last=last)
    assert r["unpaid"] == [(month, "claude")]
    assert s.costs.save_settings({"prices": [], "months": {"2026-01": {"claude": 180.0}}})   # stays valid until something else is filled in
    r, m = ask(s, "client-a", "client-b", first=first, last=last)
    assert r["unpaid"] == [] and sum(x["paid"] for x in m.values()) == pytest.approx(180)
    alone = ask(s, "client-a")[1]
    assert sum(x["paid"] for x in alone.values()) < 180                                       # the rest belongs to client-b
    assert m["client-a", "mystery-9"]["unknown"] == 1100 and m["client-a", "mystery-9"]["paid"] > 0
    assert make().costs.own["months"] == {"2026-01": {"claude": 180.0}}


def test_diary_per_day_and_project(world):
    cfg, log, make, _ = world
    log("a", [START, answer(60, "a1", 4000), answer(300, "a2", 100, model="mystery-9")])
    log("b", [START, answer(120, "b1", 1000)], project="=client;b")
    s = make()
    folder, month = os.path.join(cfg["hours_dir"], "diary"), DAY.isoformat()[:7]
    text = open(os.path.join(folder, f"diary-{month}.csv"), encoding="utf-8-sig").read().splitlines()
    assert text[1].startswith(f'{DAY},"\'=client;b",2,0.03,')
    assert text[2].split(",")[:3] == [DAY.isoformat(), "client-a", "5"] and text[2].endswith(",unknown")
    assert len(open(os.path.join(folder, f"models-{month}.csv")).read().splitlines()) == 4
    shutil.rmtree(cfg["claude_projects_dir"])
    s.usage.db.execute("delete from day")
    s.book.logs.clear()
    s.costs._write(month)
    assert any("-kept-" in n for n in os.listdir(folder))     # a diary that shrinks never disappears


def test_costs_only_for_your_own_page(world):
    import server
    cfg, log, _, _ = world
    log("a", [START, answer(60, "a1", 4000)])
    log("b", [START, answer(60, "b1", 4000)], project="other-secret")
    srv = server.make_server({**server.load_config(), **cfg, "stats": True, "host": "127.0.0.1"}, port=0)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]

    def call(path, body=None, **heads):
        req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}", **heads})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()
    try:
        ask = {"from": DAY.isoformat(), "to": DAY.isoformat(), "projects": [project_id("/w/client-a")]}
        for _ in range(200):
            code, text = call("/api/costs", ask)
            if "claude-opus-5-6" in text:
                break
            time.sleep(.1)
        assert code == 200 and "client-a" in text and "other-secret" not in text
        assert "claude" not in call("/api/hours", ask)[1].replace('"claude":', "")
        assert call("/api/state", Host="evil.example:80")[0] == 403 and call("/", Host=f"localhost:{port}")[0] == 200
        assert call("/api/prices", {}, Origin="http://evil.example")[0] == 403
        assert call("/api/prices", {"prices": 1})[0] == 400 and call("/api/prices", {})[0] == 200
        assert call("/data/hours/usage.db")[0] == 404
    finally:
        srv.shutdown()
        srv.server_close()


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_margin_and_minimum_rate_are_right(tmp_path):
    js = f"""import {{ costSummary, costCsv }} from "{os.path.abspath('web/js/hours-calc.js')}";
    const m = (model, minutes, api, paid, unknown = 0) => ({{ model, minutes, n: 1, in: 1, out: 1, read: 1, write: 1, unknown, api, paid }});
    const ps = [{{ id: "a", name: "=a", minutes: 120, own: 60, models: [m("x", 90, 20, 5), m("y", 30, 10, 1)] }}, {{ id: "b", name: "b", minutes: 60, own: 0, models: [m("x", 60, 15, 3)] }}];
    const o = {{ rate: 50, own: true, ownRate: 95, ownCost: 40, margin: 70 }}, s = costSummary(ps, o), x = costSummary(ps, {{ ...o, model: "y" }});
    console.log(JSON.stringify([s.total, x.lines.map((l) => [l.minutes, l.revenue, l.api]), costSummary([{{ id: "c", name: "c", minutes: 0, own: 0, models: [] }}], o).total.floor, costCsv(ps, o, {{ from: "1", to: "2" }}, false).split("\\r\\n")[0]]));"""
    out = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout
    t, only_y, empty, head = json.loads(out)
    assert (t["minutes"], t["revenue"], t["api"], t["paid"], t["guide"]) == (180, 24500, 4500, 900, 4000)
    assert (t["perHour"], t["floor"], t["marginApi"], t["profit"]) == (1500, 5000, 16000, 19600)
    assert only_y == [[30, 2500, 1000]] and empty is None and head.startswith('"INTERNAL')


def test_currency_never_silently_wrong(world):
    cfg, log, make, ask = world
    log("a", [START, answer(60, "a1", 1_000_000, model="claude-haiku-4-5", inp=0)])
    usd = lambda s: ask(s, "client-a")[1]["client-a", "claude-haiku-4-5"]  # noqa: E731
    cfg["currency"] = "USD"
    assert usd(make())["api"] == 5
    cfg["currency"] = "GBP"
    s = make()
    r, m = ask(s, "client-a")
    assert r["no_rate"] and m["client-a", "claude-haiku-4-5"]["unknown"] == 1_000_000 and m["client-a", "claude-haiku-4-5"]["api"] == 0
    assert s.costs.save_settings({"prices": [], "months": {DAY.isoformat()[:7]: {"rate": .8, "claude": 100}}})
    assert usd(s)["api"] == 4 and usd(make())["paid"] == 100
    cfg["currency"] = "EUR"                              # amounts in pounds must not be shown as euros
    s = make()
    assert s.costs.settings()["other_currency"] and ask(s, "client-a")[0]["unpaid"] and s.costs.own["months"] == {}
    assert any(n.startswith("own-prices-kept-") for n in os.listdir(cfg["hours_dir"]))


def test_damaged_book_and_copy_do_not_stop_the_office(world):
    cfg, log, make, _ = world
    log("a", [START, answer(60, "a1", 4000)])
    make().usage.db.close()
    for n in ("usage.db", "usage.copy.db"):
        with open(os.path.join(cfg["hours_dir"], n), "wb") as fh:
            fh.write(b"broken" * 500)
    s = make()
    assert s.ready and s.hours(DAY, DAY, {project_id("/w/client-a")})["projects"] and s.usage.rows(DAY, DAY)     # counted again from the logs


def test_diary_follows_the_language(world):
    from office import i18n
    cfg, log, make, _ = world
    log("a", [START, answer(60, "a1", 4000, model="claude-haiku-4-5")])
    i18n.set_language("nl")
    try:
        make()
    finally:
        i18n.set_language("en")
    with open(os.path.join(cfg["hours_dir"], "diary", f"diary-{DAY.isoformat()[:7]}.csv"), encoding="utf-8-sig") as fh:
        head, line = fh.read().splitlines()
    assert head.startswith("Datum;Project;") and head.endswith("API-waarde in EUR") and ";0,02;" in line


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_reading_amounts_and_prices():
    js = f"""import {{ readNumber as r }} from "{os.path.abspath('web/js/hours-calc.js')}";
    console.log(JSON.stringify([r("", true), String(r("stopped", true)), r("1.250", true, true), r("1.250", false, true), r("1,250", true, false), r("0,125", false, true), r(".125", false, false), r("1.250,50", true, true), String(r("-5", true))]));"""
    out = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout
    assert json.loads(out) == [None, "NaN", 1250, 1.25, 1250, .125, .125, 1250.5, "NaN"]


def test_own_price_goes_first_also_after_a_newer_supplied_one():
    M = 1_000_000
    price = lambda model, since: {"model": model, "since": since, "input": 1, "output": 1, "read": 1, "write5": 1, "write60": 1}  # noqa: E731
    own = Prices(clean_settings({"prices": [price("claude-opus-5-6", "2026-12-01"), price("gpt-5.6", "2026-12-01"), price("gpt-oss:20b", "2026-12-01")], "months": {}}))
    for model in ("claude-opus-5-6", "gpt-5.6", "gpt-oss:20b"):
        assert own.dollars(row(model, "2026-12-22", input=M))[0] == 1
    assert model_name("claude-haiku-4-5-20251001[1m]") == "claude-haiku-4-5"


def test_diary_saved_by_a_spreadsheet_does_not_stop_the_scoreboard(world):
    cfg, log, make, _ = world
    log("a", [START, answer(60, "a1", 4000)])
    make()
    path = os.path.join(cfg["hours_dir"], "diary", f"diary-{DAY.isoformat()[:7]}.csv")
    with open(path, "wb") as fh:
        fh.write("Datum;caf\xe9".encode("cp1252"))
    assert make().ready and "client-a" in open(path, encoding="utf-8-sig").read()


def test_one_old_log_does_not_prove_that_tokens_are_complete(world):
    _, log, make, _ = world
    log("a", [answer(-60 * 86400, "a1", 4000)])
    s = make()
    assert s.usage.status()["since"] == {"claude": (dt.date.today() - dt.timedelta(29)).isoformat()} and s.usage.status()["first"] < s.usage.status()["since"]["claude"]


def test_paid_without_usage_is_mentioned(world):
    _, log, make, ask = world
    log("a", [START, answer(60, "a1", 4000)])
    s = make()
    assert s.costs.save_settings({"prices": [], "months": {"2026-01": {"claude": 100, "codex": 50}}})
    assert [DAY.isoformat()[:7], "codex", 50] in ask(s, "client-a")[0]["undivided"]


def test_codex_answer_counts_once_in_either_order():
    use, st = count(900, 0, 40), {}
    first = codex_answer(codex(0, "event_msg", type="token_count", info={"last_token_usage": use, "total_token_usage": use}), st, "x", 5)
    second = codex_answer(codex(0, "token_usage_record", response_id="r1", usage=use), st, "x", 5.1)
    third = codex_answer(codex(0, "token_usage_record", response_id="r2", usage=use), st, "x", 9)
    assert first[0] == second[0] != third[0]


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_hours_without_tokens_are_never_free():
    js = f"""import {{ costSummary as c, costCsv }} from "{os.path.abspath('web/js/hours-calc.js')}";
    const m = {{ model: "x", minutes: 60, n: 1, in: 1, out: 1, read: 1, write: 1, unknown: 0, api: 10, paid: 5 }}, o = {{ rate: 50, margin: 50 }};
    const none = [{{ id: "a", name: "a", minutes: 600, own: 0, untracked: 600, models: [] }}], half = [{{ id: "a", name: "a", minutes: 120, own: 0, untracked: 60, models: [m] }}], bit = [{{ id: "a", name: "a", minutes: 62, own: 0, untracked: 2, models: [m] }}];
    console.log(JSON.stringify([c(none, o).total, c(half, o).total, c(bit, o).total.incomplete, costCsv(none, o, {{ from: "1", to: "2" }}, true, false).split("\\r\\n")[5]]));"""
    none, half, bit, line = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)
    assert none["none"] and none["perHour"] is None and none["floor"] is None and line.endswith("unknown,,,500.00,,,")
    assert half["incomplete"] and half["perHour"] == 1000 and half["floor"] == 2000 and bit is False


def test_everything_you_pay_for_is_visible(world):
    cfg, log, make, ask = world
    cfg["ignore_dirs"] = ["/w/.chores"]
    log("a", [START, answer(600, "a1", 4000)])
    log("b", [START, answer(600, "b1", 4000)], project="client-b")
    log("h", [START, answer(600, "h1", 4000)], project=".chores/folder")
    log("q", [answer(0, "l1", 4000)], project="loose-question")
    s = make()
    assert s.costs.save_settings({"prices": [], "months": {DAY.isoformat()[:7]: {"claude": 100}}})
    r, _ = ask(s, "client-a")
    assert [(g["kind"], g["name"], g["count"], g["unpaid"]) for g in r["rest"]] == [("other", "", 1, False), ("helper", "chores", 1, False), ("untimed", "loose-question", 1, False)]
    assert sum(m["paid"] for g in (*r["projects"], *r["rest"]) for m in g["models"]) == pytest.approx(100) and [p["name"] for p in r["projects"]] == ["client-a"]
    hours = json.dumps(s.hours(DAY, DAY, {project_id("/w/client-a")}))
    assert "chores" not in hours and "loose" not in hours            # never in the document for a client
    diary = open(os.path.join(cfg["hours_dir"], "diary", f"diary-{DAY.isoformat()[:7]}.csv"), encoding="utf-8-sig").read()
    assert "chores (helper program),0,0.00" in diary


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_table_adds_up_to_the_amount_paid():
    js = f"""import {{ costSummary as c, costCsv }} from "{os.path.abspath('web/js/hours-calc.js')}";
    const m = (paid) => [{{ model: "x", minutes: 60, n: 1, in: 1, out: 1, read: 1, write: 1, unknown: 0, api: 10, paid }}], o = {{ rate: 50, margin: 50 }};
    const ps = ["a", "b"].map((id) => ({{ id, name: id, minutes: 60, own: 0, untracked: 0, models: m(100 / 3) }})), helper = {{ kind: "helper", name: "h", count: 1, unpaid: false, models: m(100 / 3) }};
    const s = c(ps, o, [helper]), u = c([ps[0]], o, [{{ ...helper, kind: "other", name: "" }}, helper]);
    console.log(JSON.stringify([[...s.lines, ...s.rest].map((l) => l.paid), s.all, s.total, u.all.profit, costCsv(ps, o, {{ from: "1", to: "2", rest: [helper] }}, true, false)]));"""
    paid, whole, total, partly, text = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)
    assert sorted(paid) == [3333, 3333, 3334] and whole["paid"] == 10000
    assert total["perHour"] == 1000 and total["minutes"] == 120        # helper programs do not change the minimum rate
    assert whole["profit"] == 0 and partly is None
    assert "Everything together," in text and "h (helper program),,no measured hours," in text


def test_missing_book_comes_back_from_the_copy(world):
    cfg, log, make, ask = world
    f = log("a", [START, answer(10, "m1", 400)])
    s = make()
    before = ask(s, "client-a")[1]
    s.usage.done(time.time() + 86400)
    s.usage.db.close()
    f.unlink()
    for n in os.listdir(cfg["hours_dir"]):
        if n.startswith("usage.db"):
            os.unlink(os.path.join(cfg["hours_dir"], n))
    os.unlink(cfg["stats_file"])
    state._scan_cache.clear()
    assert before and ask(make(), "client-a")[1] == before


def test_busy_while_restoring_keeps_the_good_copy(world, monkeypatch):
    import sqlite3

    from office import usage
    cfg, log, make, ask = world
    log("a", [START, answer(10, "m1", 400)])
    s = make()
    before = ask(s, "client-a")[1]
    s.usage.done(time.time() + 86400)
    s.usage.db.close()
    path, copy = (os.path.join(cfg["hours_dir"], n) for n in ("usage.db", "usage.copy.db"))
    with open(path, "wb") as fh:
        fh.write(b"broken" * 500)
    with open(copy, "rb") as fh:
        good = fh.read()
    real, calls = usage.UsageBook._open, []

    def busy(self):
        calls.append(1)
        if len(calls) == 2:
            raise sqlite3.OperationalError("database is locked")
        real(self)
    monkeypatch.setattr(usage.UsageBook, "_open", busy)
    late = usage.UsageBook(cfg["hours_dir"])
    with open(copy, "rb") as fh:
        assert late.db is None and fh.read() == good
    late.tried = 0
    assert late.ready() and [r["output"] for r in late.rows(DAY, DAY)] == [400]
    assert before


def test_half_a_line_is_read_whole_next_time(world, monkeypatch):
    """The rest of a line that is being written arrives between two reads."""
    from office import usage
    cfg, log, make, _ = world
    f = log("a", [START, answer(60, "a1", 100)])
    line = json.dumps({"cwd": "/w/client-a", **answer(120, "a2", 7)}).encode() + b"\n"
    whole = f.read_bytes() + line

    def slow(path, *a, **k):
        fh = open(path, *a, **k)
        if str(path) != str(f):
            return fh

        class Slow:
            def __enter__(self):
                return self

            def __exit__(self, *x):
                fh.close()

            def __getattr__(self, n):
                return getattr(fh, n)

            def readlines(self, n):
                got = fh.readlines(n)
                if got and not got[-1].endswith(b"\n"):
                    f.write_bytes(whole)
                return got
        return Slow()
    for module, read in ((stats, lambda rec: stats.scan_log(str(f), rec)), (usage, None)):
        f.write_bytes(whole[:-40])
        monkeypatch.setattr(module, "open", slow, raising=False)
        if read:
            rec = read({})
            assert rec["off"] == len(whole) - len(line)
            assert read(rec)["off"] == len(whole)
        else:
            book = usage.UsageBook(cfg["hours_dir"])
            for _ in range(2):
                book.read({"path": str(f), "size": os.path.getsize(f), "source": "claude", "sub": False}, "/w/client-a")
            assert sum(r["output"] for r in book.rows(DAY, DAY)) == 107


def test_diary_keeps_the_old_file_when_tokens_would_be_emptied(world):
    cfg, log, make, _ = world
    log("a", [START, answer(60, "a1", 4000), answer(300, "a2", 100)])
    s = make()
    folder, month = os.path.join(cfg["hours_dir"], "diary"), DAY.isoformat()[:7]
    kept = lambda: [n for n in os.listdir(folder) if n.startswith("diary-") and "-kept-" in n]  # noqa: E731
    s.costs._write(month)
    assert s.costs.save_settings({"prices": [{"model": "claude-opus-5-6", "since": "2026-01-01", "input": 0, "output": 0, "read": 0, "write5": 0, "write60": 0}], "months": {}})
    s.costs._write(month)
    assert not kept()                                         # another price is not a loss
    s.usage.db.execute("delete from day")
    s.costs._write(month)                                     # as many lines as before, but without tokens
    assert len(kept()) == 1
    with open(os.path.join(folder, kept()[0]), encoding="utf-8-sig") as fh:
        assert ",4100," in fh.read()


def test_paid_amount_is_divided_by_tokens_when_everything_is_free(world):
    _, log, make, ask = world
    log("a", [START, answer(60, "a1", 1000)])
    log("b", [START, answer(60, "b1", 5000)], project="client-b")
    s = make()
    free = {"model": "claude-opus-5-6", "since": "2026-01-01", "input": 0, "output": 0, "read": 0, "write5": 0, "write60": 0}
    assert s.costs.save_settings({"prices": [free], "months": {DAY.isoformat()[:7]: {"claude": 80}}})
    m = ask(s, "client-a", "client-b")[1]
    assert [round(m[p, "claude-opus-5-6"]["paid"], 2) for p in ("client-a", "client-b")] == [20, 60]


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_unpriced_time_does_not_lower_the_rate_and_guidance_counts_as_revenue():
    js = f"""import {{ costSummary as c, costCsv }} from "{os.path.abspath('web/js/hours-calc.js')}";
    const m = (model, minutes, api, unknown) => ({{ model, minutes, n: 1, in: 100, out: 0, read: 0, write: 0, unknown, api, paid: 1 }});
    const ps = [{{ id: "a", name: "a", minutes: 120, own: 60, models: [m("x", 60, 30, 0), m("y", 60, 0, 100)] }}], known = [{{ ...ps[0], models: [m("x", 120, 30, 0)] }}];
    const o = {{ rate: 50, margin: 0 }}, g = {{ rate: 0, own: true, ownRate: 95, ownCost: 40, margin: 0 }}, line = (p, o) => costCsv(p, o, {{ from: "1", to: "2" }}, true, false).split("\\r\\n")[5].split(",");
    console.log(JSON.stringify([c(ps, o).total, line(ps, o), line(known, g)]));"""
    total, csv, guide = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)
    assert (total["perHour"], total["floor"]) == (3000, 3000)         # 30.00 for the hour with a price, not 15.00 over both
    assert csv[8:11] == ["30.00 (incomplete)"] * 3 and csv[12] == "70.00 (incomplete)"
    assert guide[11:] == ["95.00", "25.00", "1.00", "54.00"]


def test_a_damaged_book_never_replaces_the_good_copy(world):
    """Damage at any place in the book, while the office runs: afterwards every token is still there."""
    cfg, log, make, _ = world
    log("a", [START] + [answer(10 + i, f"m{i}", 400) for i in range(300)])
    s = make()
    now = time.time()
    s.usage.done(now + 86400)
    path, copy = (os.path.join(cfg["hours_dir"], n) for n in ("usage.db", "usage.copy.db"))
    s.usage.db.close()
    with open(path, "rb") as fh:
        whole = fh.read()
    with open(copy, "rb") as fh:
        good = fh.read()
    from office import usage
    for page in range(1, len(whole) // 4096):
        with open(path, "wb") as fh:
            fh.write(whole)
        with open(copy, "wb") as fh:
            fh.write(good)
        book = usage.UsageBook(cfg["hours_dir"])
        with open(path, "r+b") as fh:
            fh.seek(page * 4096)
            fh.write(b"\xff" * 4096)
        book.db.close()                                       # no page left in memory, but the check at the start is behind us
        book.db = __import__("sqlite3").connect(path, check_same_thread=False)
        for day in (2, 3):
            stats.Stats._try(book.done, now + day * 86400)
        book.db.close()
        again = usage.UsageBook(cfg["hours_dir"])
        assert sum(r["output"] for r in again.rows(DAY, DAY)) == 300 * 400, page
        again.db.close()


def test_a_failed_copy_is_tried_again_the_same_day(world, monkeypatch):
    cfg, log, make, _ = world
    log("a", [START, answer(10, "m1", 400)])
    s, now = make(), time.time() + 86400
    copy, real = os.path.join(cfg["hours_dir"], "usage.copy.db"), os.replace
    os.unlink(copy)

    def full(*a):
        raise OSError("disk full")
    monkeypatch.setattr(os, "replace", full)
    with pytest.raises(OSError):
        s.usage.done(now)
    monkeypatch.setattr(os, "replace", real)
    s.usage.done(now + 60)
    assert os.path.exists(copy)


def test_a_closed_usage_book_is_not_the_same_as_no_usage(world, monkeypatch):
    cfg, log, make, ask = world
    log("a", [START, answer(60, "a1", 4000)])
    s = make()
    assert s.costs.save_settings({"prices": [], "months": {DAY.isoformat()[:7]: {"claude": 100}}})
    assert ask(s, "client-a")[0]["closed"] is False
    import sqlite3

    def busy(*_):
        raise sqlite3.OperationalError("database is locked")
    monkeypatch.setattr(s.usage, "rows", busy)
    r = ask(s, "client-a")[0]
    assert r["closed"] and not r["undivided"] and r["projects"][0]["untracked"] > 0
    monkeypatch.undo()
    s.usage.db.close()
    s.usage.db = None
    r = ask(s, "client-a")[0]
    assert r["closed"] and not r["undivided"]


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_a_small_project_without_tokens_makes_the_total_incomplete():
    js = f"""import {{ costSummary as c }} from "{os.path.abspath('web/js/hours-calc.js')}";
    const m = {{ model: "x", minutes: 970, n: 1, in: 1, out: 1, read: 1, write: 1, unknown: 0, api: 97, paid: 5 }};
    const s = c([{{ id: "a", name: "a", minutes: 970, own: 0, untracked: 0, models: [m] }}, {{ id: "b", name: "b", minutes: 30, own: 0, untracked: 30, models: [] }}], {{ rate: 50, margin: 0 }});
    console.log(JSON.stringify([s.total, s.all.profit]));"""
    total, profit = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)
    assert total["incomplete"] and total["untracked"] == 30 and total["perHour"] == 600 and profit is None


def test_hours_that_could_not_be_saved_are_tried_again(world, monkeypatch):
    cfg, log, make, _ = world
    log("a", [START, answer(60, "a1", 4000)])
    s = make()
    month = os.path.join(cfg["hours_dir"], DAY.isoformat()[:7] + ".json")
    log("a", [answer(120, "a2", 10)], mode="a")
    before, real = os.path.getsize(month), s.book._save

    def full(*_):
        raise OSError("disk full")
    monkeypatch.setattr(s.book, "_save", full)
    with pytest.raises(OSError):
        s.collect()
    monkeypatch.setattr(s.book, "_save", real)
    os.unlink(month)
    s.collect()
    assert os.path.getsize(month) >= before


@pytest.mark.parametrize("trouble", ["usage", "scan", "book"])
def test_old_usage_counts_when_the_first_reading_failed(world, monkeypatch, trouble):
    import sqlite3

    from office import usage
    cfg, log, make, _ = world
    f = log("a", [answer(-80 * 86400, "a1", 10), answer(60, "a2", 10)])
    s = stats.Stats(cfg, discover_files, project_key, project_name, project_id)

    def fails(*_, **__):
        raise (OSError if trouble == "scan" else sqlite3.OperationalError)("for a moment")
    if trouble == "book":
        s.usage.db.close()
        s.usage.db, s.usage.tried = None, time.time()
        real = s.usage._done
        s.usage._done = lambda now: (setattr(s.usage, "tried", 0), real(now))
    else:
        monkeypatch.setattr(*{"usage": (usage, "claude_answer"), "scan": (stats, "scan_log")}[trouble], fails)
    s.collect()
    monkeypatch.undo()
    s.collect()
    assert f.exists() and sum(r["output"] for r in s.usage.rows(DAY - dt.timedelta(100), DAY)) == 20
    s.usage.done(time.time() + 70 * 86400)
    assert s.usage.db.execute("select count(*) from answer").fetchone()[0] == 0       # closed off later all the same


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_document_says_when_tokens_are_older_than_the_usage_book(world):
    _, log, make, ask = world
    log("a", [START, answer(60, "a1", 4000)])
    s = make()
    r = ask(s, "client-a")[0]
    js = f"""import {{ tokensMissing as m }} from "{os.path.abspath('web/js/hours-calc.js')}";
    const r = {json.dumps(r)}; console.log(JSON.stringify([{{}}, {{ claude: r.from }}, {{ claude: "2999-01-01" }}].map((since) => m({{ ...r, since }}))));"""
    assert json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout) == [False, False, True]


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_no_profit_over_everything_when_a_project_with_only_hours_is_not_ticked(world):
    cfg, log, make, ask = world
    log("a", [START, answer(600, "a1", 4000)])
    log("b", [START, {**START, "timestamp": ts(240)}, {**START, "timestamp": ts(480)}], project="client-b")
    log("q", [answer(0, "l1", 4000)], project="loose-question")
    s = make()
    assert s.costs.save_settings({"prices": [], "months": {DAY.isoformat()[:7]: {"claude": 100}}})
    out = []
    for names in (("client-a",), ("client-a", "client-b")):
        r = ask(s, *names)[0]
        js = f"""import {{ costSummary as c, costCsv }} from "{os.path.abspath('web/js/hours-calc.js')}";
        const r = {json.dumps(r)}, o = {{ rate: 50, margin: 0 }}; console.log(JSON.stringify([c(r.projects, o, r.rest).all.profit, costCsv(r.projects, o, r, true, false).split("\\r\\n").find((l) => l.startsWith("Everything")).split(",").at(-1)]));"""
        out.append((r, json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)))
    assert out[0][1] == [None, ""] and [g["kind"] for g in out[0][0]["rest"]] == ["other", "untimed"]
