"""Cloud agents: hook, relay and how the office shows them."""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

import pytest

from cloud import report as hook_file
from office import cloudhours, external, procs, state, stats
from office.state import build_state
from office.tail import clear_cache

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NOW = 1_800_000_000.0
REPORT, READ = "w" * 32, "r" * 32


@pytest.fixture
def relay():
    node = shutil.which("node")
    if not node or int(subprocess.run([node, "-p", "process.versions.node.split('.')[0]"], capture_output=True, text=True).stdout or 0) < 22:
        pytest.skip("needs Node 22 or newer")
    p = subprocess.Popen([node, "--experimental-strip-types", os.path.join(ROOT, "tests", "relay_node.mjs")], stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, text=True, env={**os.environ, "REPORT_TOKEN": REPORT, "READ_TOKEN": READ})
    yield f"http://127.0.0.1:{int(p.stdout.readline())}"
    p.terminate()


def call(url, token, data=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, {"Authorization": "Bearer " + token}), timeout=5) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, None


@pytest.fixture
def cfg(tmp_path, monkeypatch):
    clear_cache()
    state._scan_cache.clear()
    monkeypatch.setattr(procs, "live_processes", lambda max_age=3.0: [])
    return {"claude_projects_dir": str(tmp_path / "c"), "codex_sessions_dir": str(tmp_path / "x"), "project_dirs": [], "bots_dirs": []}


def rec(event, ago=5, id="s1:", **kw):
    return {"id": id, "source": "claude", "project": "webshop", "event": event, "t": NOW - ago, "since": NOW - ago, **kw}


def test_from_hook_to_office(relay, tmp_path, cfg):
    url = relay
    hook = {"hook_event_name": "PreToolUse", "session_id": "s1", "cwd": "/home/user/webshop", "tool_name": "Bash",
            "tool_input": {"command": "cd app && API_KEY=SECRET npm run test -- --token SECRET2"}, "prompt": "PRIVATE"}
    env = {"PATH": os.environ["PATH"], "OFFICE_URL": url, "OFFICE_TOKEN": REPORT, "no_proxy": "*"}
    subprocess.run([sys.executable, os.path.join(ROOT, "cloud", "report.py")], input=json.dumps(hook), text=True, env=env, check=True, timeout=20)
    raw = json.dumps(call(url + "/v1/status", READ)[1])
    assert not any(w in raw for w in ("SECRET", "PRIV", "npm", "s1", "/home")) and "webshop" in raw
    (tmp_path / "cloud.json").write_text(json.dumps({"url": url, "token": READ}))
    recs = external.relay({"cloud": True, "cloud_file": str(tmp_path / "cloud.json")})
    st = build_state(cfg, ext={"relay": recs, "relay_configured": True})
    a = st["agents"][0]
    assert (a["place"], a["status"], a["activity"], a["project_name"]) == ("cloud", "active", "testing", "webshop")
    assert st["rooms"][0]["cloud"] == 1 and st["counts"]["cloud_active"] == 1 and st["sources"]["cloud"]["ok"]


def test_relay_keys_and_cleanup(relay):
    def report(token, **kw):
        return call(relay + "/v1/report", token, json.dumps(kw).encode())[0]
    assert call(relay + "/v1/status", "wrong")[0] == call(relay + "/v1/status", REPORT)[0] == 401  # the cloud may not read along
    assert report("wrong", id="a:", event="tool") == report(READ, id="a:", event="tool") == 401
    assert report(REPORT, id="a:", event="nonsense") == 400 and report(REPORT, id="a:", event="tool", x="y" * 5000) == 413
    assert report(REPORT, id="a:", event="tool", project="<b>x", tool="Bash", secret="PRIVATE") == report(REPORT, id="a:sub", event="thinking") == 200
    agents = call(relay + "/v1/status", READ)[1]["agents"]
    assert {a["id"] for a in agents} == {"a:", "a:sub"} and "PRIV" not in str(agents) and "<" not in str(agents) and "Bash" not in str(agents)
    assert report(REPORT, id="a:", event="gone") == 200 and call(relay + "/v1/status", READ)[1]["agents"] == []


def test_hook_never_holds_up_the_session():
    env = {"PATH": os.environ["PATH"], "OFFICE_URL": "http://127.0.0.1:9", "no_proxy": "*"}
    r = subprocess.run([sys.executable, os.path.join(ROOT, "cloud", "report.py")], input='{"hook_event_name":"Stop","session_id":"x"}',
                       text=True, env=env, capture_output=True, timeout=20)
    assert r.returncode == 0 and not r.stdout and not r.stderr


@pytest.mark.parametrize("recs,expected", [
    ([rec("tool", 3000, doing="running")], "active"),          # a long tool stays busy
    ([rec("tool", 4000, doing="running")], "idle"),           # no news for too long
    ([rec("tool", 4000, doing="running"), rec("tool", 5, id="s1:sub", doing="reading")], "active"),  # the subagent proves life
    ([rec("thinking", 60)], "active"), ([rec("thinking", 1200)], "idle"),
    ([rec("waiting", 60)], "waiting"), ([rec("done", 60)], "waiting"), ([rec("done", 1200)], "idle"), ([rec("start", 5)], "idle"),
])
def test_status_from_report(cfg, recs, expected):
    st = build_state(cfg, now=NOW, ext={"relay": recs})
    assert next(a for a in st["agents"] if not a["sub"])["status"] == expected


def test_done_and_old_disappears_and_nothing_without_a_source(cfg):
    assert build_state(cfg, now=NOW, ext={"relay": [rec("done", 7 * 3600)]})["agents"] == []
    st = build_state(cfg, now=NOW)
    assert st["agents"] == [] and not st["sources"]["cloud"]["ok"] and st["counts"]["cloud_active"] == 0


def test_cloud_agent_sits_in_the_room_of_the_existing_project(cfg, tmp_path):
    repo = tmp_path / "Webshop"
    log = tmp_path / "c" / "-w" / "a.jsonl"
    repo.mkdir(), log.parent.mkdir(parents=True)
    log.write_text(json.dumps({"type": "user", "sessionId": "a", "cwd": str(repo), "timestamp": state.iso(NOW - 4000), "message": {"role": "user", "content": "x"}}) + "\n")
    os.utime(log, (NOW - 4000, NOW - 4000))
    st = build_state(cfg, now=NOW, ext={"relay": [rec("thinking")]})
    assert [r["name"] for r in st["rooms"]] == ["Webshop"]
    assert {a["project"] for a in st["agents"]} == {st["rooms"][0]["id"]}


@pytest.mark.parametrize("own,before,after", [("waiting", "active", "waiting"), ("busy", "waiting", "active"), ("idle", "active", "waiting")])
def test_claude_code_knows_it_itself(own, before, after):
    ext = {"claude": {"s": {"status": own, "waiting_for": "permission prompt"}}, "claude_t": NOW}
    assert external.local_status(ext, "s", NOW - 60, NOW, 900, before, "running")[0] == after
    assert external.local_status(ext, "s", NOW, NOW, 900, before, "running") is None  # the log is newer
    assert external.local_status(ext, "other", NOW - 60, NOW, 900, before, "running") is None


def test_codex_cloud_list(monkeypatch, cfg):
    monkeypatch.setattr(external, "_require", lambda *a: None)
    monkeypatch.setattr(external, "_run_cli", lambda *a: json.dumps({"tasks": [
        {"id": "t1", "title": "PRIVATE task", "status": "pending", "environment_label": "someone/planner"}, {"id": "t2", "status": "ready"}]}))
    st = build_state(cfg, now=NOW, ext={"codex": external.codex_cloud()})
    assert [(a["kind"], a["status"], a["project_name"]) for a in st["agents"]] == [("codex", "active", "planner")]
    assert "PRIV" not in json.dumps(st, ensure_ascii=False)


def test_bots_report_themselves(relay, tmp_path, cfg):
    (tmp_path / "cloud.json").write_text(json.dumps({"url": relay, "token": READ}))
    c = {"cloud": True, "cloud_file": str(tmp_path / "cloud.json")}
    links = {b["id"]: b["url"] for b in external.bot_links(c)}

    def rpc(url, method, params=None, id=1):
        return call(url, "", json.dumps({"jsonrpc": "2.0", "id": id, "method": method, "params": params or {}}).encode())
    assert rpc(links["muse"], "initialize", {"protocolVersion": "2025-03-26"})[1]["result"]["protocolVersion"] == "2025-03-26"
    assert [t["name"] for t in rpc(links["muse"], "tools/list")[1]["result"]["tools"]] == ["report_status"]
    assert rpc(links["muse"].replace("/muse/", "/grok/"), "tools/list")[0] == 404      # one bot's key does not work for another
    assert rpc(links["muse"][:-1] + "z", "tools/list")[0] == 404 and call(links["muse"], "")[0] == 405
    ok = rpc(links["muse"], "tools/call", {"name": "report_status", "arguments": {"status": "busy", "kind": "reading", "project": "Travel plan", "secret": "PRIVATE"}})[1]
    bad = rpc(links["dots"], "tools/call", {"name": "report_status", "arguments": {"status": "constructor"}})[1]
    assert not ok["result"]["isError"] and bad["result"]["isError"]
    st = build_state(cfg, ext={"relay": external.relay(c), "relay_configured": True})
    assert [(b["name"], b["status"], b["activity"], b["target"]) for b in st["bots"]] == [("Muse", "active", "reading", "Travel plan")]
    assert st["agents"] == [] and st["rooms"] == [] and "PRIV" not in json.dumps(st, ensure_ascii=False)
    assert not any(u.rsplit("/", 1)[1] in json.dumps(st) for u in links.values())


@pytest.mark.parametrize("event,ago,expected", [("tool", 60, "active"), ("tool", 1900, "idle"), ("waiting", 60, "waiting"), ("done", 60, "idle")])
def test_bot_that_goes_silent(event, ago, expected):
    bots = external.relay_bots({"relay": [rec(event, ago, id="grok:", source="grok")]}, NOW)
    assert [b["status"] for b in bots] == [expected]


# ---- cloud hours
def start_relay(folder):
    node = shutil.which("node")
    if not node or int(subprocess.run([node, "-p", "process.versions.node.split('.')[0]"], capture_output=True, text=True).stdout or 0) < 22:
        pytest.skip("needs Node 22 or newer")
    p = subprocess.Popen([node, "--experimental-strip-types", os.path.join(ROOT, "tests", "relay_node.mjs")], stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, text=True, env={**os.environ, "REPORT_TOKEN": REPORT, "READ_TOKEN": READ, "HOURS_DIR": folder})
    return p, f"http://127.0.0.1:{int(p.stdout.readline())}"


def book(tmp_path, url="", save=stats.save_json, **cfg):
    (tmp_path / "cloud.json").write_text(json.dumps({"url": url, "token": READ}))
    (tmp_path / "hours").mkdir(exist_ok=True)
    return cloudhours.CloudBook(str(tmp_path / "hours"), {"cloud": True, "cloud_file": str(tmp_path / "cloud.json"), **cfg}, state.project_id, stats.load_json, save)


def send(url, event, id="a:", project="webshop", **kw):
    return call(url + "/v1/report", REPORT, json.dumps({"id": id, "event": event, "project": project, "source": "claude", **kw}).encode())[0]


def test_times_survive_a_restart_until_the_office_has_them(tmp_path):
    folder = str(tmp_path / "data")
    p, url = start_relay(folder)
    send(url, "thinking"), time.sleep(0.05), send(url, "tool", doing="reading"), time.sleep(0.05), send(url, "done")
    p.terminate(), p.wait(10)
    p, url = start_relay(folder)
    try:
        assert call(url + "/v1/hours", REPORT)[0] == 401                           # the cloud may not read the times back
        first = call(url + "/v1/hours", READ)[1]
        assert first["kept"] and len(first["rows"]) == 1 and first["rows"][0]["b"] - first["rows"][0]["a"] >= 90
        assert set(first["rows"][0]) == {"n", "id", "a", "b", "project", "ref"}

        def full(*_):
            raise OSError("disk full")
        failing = book(tmp_path, url, full)
        failing.fetch()
        assert failing.state == "error" and call(url + "/v1/hours", READ)[1]["rows"]   # not stored here, so not deleted there
        off = book(tmp_path, url, cloud=False)
        off.fetch()
        assert off.state == "off" and call(url + "/v1/hours", READ)[1]["rows"]
        b = book(tmp_path, url)
        b.fetch()
        assert b.state == "ok" and call(url + "/v1/hours", READ)[1]["rows"] == []
        assert book(tmp_path, url).rows == b.rows and b.since
        old = json.dumps({"epoch": "old", "until": 99}).encode()
        send(url, "thinking"), time.sleep(0.05), send(url, "done")
        assert call(url + "/v1/hours", READ, old)[0] == 409 and len(call(url + "/v1/hours", READ)[1]["rows"]) == 1
    finally:
        p.terminate()


def test_which_time_counts():
    """Same rules as on your computer: waiting, long silences and what a bot says about itself do not count."""
    if not shutil.which("node"):
        pytest.skip("needs node")
    js = """import(%s).then(async (m) => { let t = 1e6; const r = m.createRelay('m'.repeat(32), 'l'.repeat(32), () => t, "");
      const go = (d) => r(new Request('http://x/v1/report', { method: 'POST', headers: { authorization: 'Bearer ' + 'm'.repeat(32), 'content-length': '9' }, body: JSON.stringify({ source: 'claude', project: 'p', ...d }) }));
      const run = async (id, steps) => { for (const [dt, event, doing] of steps) { t += dt; await go({ id, event, doing }); } };
      await run('a:', [[0, 'start'], [50, 'thinking'], [60, 'tool', 'running'], [1200, 'thinking'], [30, 'done'], [500, 'thinking'], [400, 'tool', 'reading'], [10, 'waiting'], [90, 'thinking'], [20, 'tool', 'agents'], [600, 'thinking'], [5, 'gone']]);
      await run('b:', [[0, 'tool', 'running'], [1900, 'thinking']]);
      t += 1; await go({ id: 'muse:', source: 'muse', event: 'tool' }); t += 60; await go({ id: 'muse:', source: 'muse', event: 'done' });
      const d = await (await r(new Request('http://x/v1/hours', { headers: { authorization: 'Bearer ' + 'l'.repeat(32) } }))).json();
      console.log(JSON.stringify([d.kept, d.rows.map((x) => [x.id, (x.b - x.a) / 1000])])); })""" % json.dumps(os.path.join(ROOT, "cloud", "relay.ts"))
    out = subprocess.run(["node", "--experimental-strip-types", "-e", js], capture_output=True, text=True, timeout=30)
    assert json.loads(out.stdout) == [False, [["a:", 1290], ["a:", 10], ["a:", 20], ["a:", 5]]], out.stderr


def test_never_double_and_linking(tmp_path):
    b, H = book(tmp_path), 3600_000

    def row(id, a, z, project="", ref=""):
        return {"n": 1, "id": id, "a": a * H, "b": z * H, "project": project, "ref": ref}
    assert b.take([row("s1:", 10, 11, "Webshop"), row("s1:", 11, 12, "Webshop"), row("s1:x", 10, 11, "Webshop"), row("s1:", 12, 13)], 1)
    assert not b.take([row("s1:", 10, 12, "Webshop")], 1)                                 # fetched once more
    b.take([row("s2:", 10, 11, ref="session_" + "a" * 12), row("s3:", 1, 2, ref="session_x\"><script>")], 1)
    lo, hi = 0, 100 * 3600
    got = {g["id"]: g for g in b.report(lo, hi, {"webshop": "p-0123456789"})}
    assert (got["name:webshop"]["minutes"], got["name:webshop"]["project"]) == (240, "p-0123456789")   # 3 hours main session plus 1 hour subagent
    assert got["session:s2"]["project"] == "" and got["session:s2"]["link"].endswith("a" * 12) and got["session:s3"]["link"] == ""
    assert b.report(10.5 * 3600, 11 * 3600, {})[0]["minutes"] == 60                       # exactly half of the hour, two agents
    assert b.choose("session:s2", "p-0123456789") and not b.choose("session:s2", "x") and not b.choose("does not exist", "p-0123456789")
    again = book(tmp_path)
    assert {g["id"]: g["project"] for g in again.report(lo, hi, {})}["session:s2"] == "p-0123456789"
    assert again.choose("session:s2", "") and not any(g["project"] for g in again.report(lo, hi, {}) if g["id"] == "session:s2")


def test_a_damaged_file_is_kept(tmp_path):
    (tmp_path / "hours").mkdir()
    (tmp_path / "hours" / "cloud-hours.json").write_text("{broken")
    b = book(tmp_path)
    assert b.rows == {} and any("broken" in n for n in os.listdir(tmp_path / "hours"))
    b.fetch()
    assert b.state == "off"


def test_project_name_is_the_main_folder_and_both_hooks_are_equal(tmp_path):
    repo = tmp_path / "shop" / "web" / "js"
    repo.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(tmp_path / "shop")], check=True)
    assert hook_file.project(str(repo)) == "shop"
    assert hook_file.report({"hook_event_name": "PreToolUse", "tool_name": "Task", "session_id": "s"})["doing"] == "agents"
    with open(os.path.join(ROOT, "cloud", "install.sh"), encoding="utf-8") as a, open(os.path.join(ROOT, "cloud", "report.py"), encoding="utf-8") as c:
        inside = a.read().split("<<'PY'\n", 1)[1].split("\nPY\n", 1)[0]
        assert [x for x in inside.splitlines() if x.strip()] == [x for x in c.read().splitlines() if x.strip()]


@pytest.mark.parametrize("remote", [False, True])
def test_a_repository_in_the_home_folder_does_not_name_your_projects(tmp_path, monkeypatch, remote):
    home, foo = tmp_path / "sam", tmp_path / "sam" / "work" / "foo"
    foo.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(home)], check=True)
    if remote:
        subprocess.run(["git", "-C", str(home), "remote", "add", "origin", "https://example.com/sam/dotfiles.git"], check=True)
    monkeypatch.setenv("HOME", str(home))
    assert hook_file.project(str(foo)) == "foo" and hook_file.project(str(home)) == ""
