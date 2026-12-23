"""The safety harness: nobody else can read the office, and nothing is sent anywhere unless you set it up yourself."""
import http.client
import json
import os
import subprocess
import sys

import pytest

import server
from conftest import ROOT
from office import external
from office.config import DEFAULTS, _read


@pytest.fixture
def port(cfg):
    srv, _t = server.serve_in_thread(cfg, port=0)
    yield srv.server_address[1]
    srv.shutdown()
    srv.server_close()


def ask(port, path, host=None, method="GET"):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    c.putrequest(method, path, skip_host=True)
    if host is not None:
        c.putheader("Host", host)
    c.endheaders()
    r = c.getresponse()
    return r.status, dict(r.getheaders()), r.read()


@pytest.mark.parametrize("path", ["/", "/app.js", "/api/state", "/api/ui", "/api/hours?from=2026-12-01&to=2026-12-02", "/api/connections", "/api/replay/sessions", "/api/events?once=1"])
def test_foreign_host_cannot_read(port, path):
    """DNS rebinding: a website points its own name at 127.0.0.1 and tries to read along."""
    for host in ("evil.example", "evil.example:8765", "127.0.0.1.evil.example", "localhost.evil.example", "192.168.1.5", None):
        code, _h, body = ask(port, path, host)
        assert code == 403 and json.loads(body) == {"error": "no access"}


def test_own_computer_can_read(port):
    for host in (f"127.0.0.1:{port}", f"localhost:{port}", f"[::1]:{port}"):
        assert ask(port, "/api/state", host)[0] == 200


def test_security_headers(port):
    _c, h, _b = ask(port, "/", "localhost")
    csp = h["Content-Security-Policy"]
    assert "default-src 'self'" in csp and "'sha256-" in csp and "frame-ancestors 'none'" in csp
    assert "unsafe-inline" not in csp.split("script-src")[1].split(";")[0]
    assert h["X-Frame-Options"] == "DENY" and h["Cross-Origin-Resource-Policy"] == "same-origin"


@pytest.mark.parametrize("host", ["0.0.0.0", "::", "192.168.1.5", "office.example"])
def test_refuses_to_listen_on_the_network(cfg, host):
    with pytest.raises(SystemExit, match="refuses"):
        server.make_server(cfg, port=0, host=host)


def test_nothing_goes_out_by_default():
    for cfg in (DEFAULTS, _read(os.path.join(ROOT, "office.config.json"))):
        assert not cfg["cloud"] and not cfg["codex_cloud"] and not cfg["claude_cli"]


def test_cloud_without_own_relay_stops(tmp_path):
    assert external.cloud_settings({"cloud_file": str(tmp_path / "none.json")}) == ("", "")
    (tmp_path / "c.json").write_text('{"url": "http://relay.example", "token": "x"}')
    assert external.cloud_settings({"cloud_file": str(tmp_path / "c.json")}) == ("", "")


@pytest.mark.parametrize("url", ["", "http://relay.example", "https://"])
def test_installer_without_own_address_stops(tmp_path, url):
    r = subprocess.run(["bash", os.path.join(ROOT, "cloud", "install.sh")], capture_output=True, text=True,
                       env={"PATH": os.environ["PATH"], "HOME": str(tmp_path), "OFFICE_URL": url})
    assert r.returncode == 1 and "docs/cloud.md" in r.stderr and not os.listdir(tmp_path)


def test_sample_data_leaves_nothing_behind_and_reads_nothing_of_yours(tmp_path, monkeypatch):
    from office import demo, procs
    monkeypatch.setenv("HOME", str(tmp_path))
    before = procs.live_processes
    sample = demo.Sample(live=False)
    try:
        home = sample.home
        paths = [sample.cfg[k] for k in ("claude_projects_dir", "codex_sessions_dir", "stats_file", "hours_dir")] + sample.cfg["project_dirs"]
        assert all(p.startswith(home) for p in paths if p) and sample.cfg["sample"]
    finally:
        sample.close()
    assert not os.path.exists(home) and os.environ["HOME"] == str(tmp_path) and procs.live_processes is before
    assert os.listdir(tmp_path) == []


def setup(tmp_path, *args, **kw):
    target = tmp_path / "office.local.json"
    r = subprocess.run([sys.executable, os.path.join(ROOT, "setup.py"), *args], capture_output=True, text=True, env={**os.environ, "OFFICE_LOCAL": str(target)}, **kw)
    return r, json.loads(target.read_text()) if target.exists() else None


def test_setup_without_questions(tmp_path):
    r, d = setup(tmp_path, "--yes", "company=Acme", "language=nl", "currency=usd", "vat_percent=21", "categories=Clients: a, B; Internal: tools")
    assert r.returncode == 0, r.stderr
    assert d == {"company": "Acme", "language": "nl", "currency": "USD", "vat_percent": 21, "categories": {"Clients": ["a", "b"], "Internal": ["tools"]}}
    assert os.stat(tmp_path / "office.local.json").st_mode & 0o077 == 0
    assert setup(tmp_path, "--yes", "accent=#112233")[1]["company"] == "Acme"


@pytest.mark.parametrize("arg", ["language=xx", "accent=red", "vat_percent=-1", "timezone=Mars/Base", "nope=1", "categories=Clients"])
def test_setup_refuses_mistakes(tmp_path, arg):
    r, d = setup(tmp_path, "--yes", arg)
    assert r.returncode == 2 and d is None


def test_setup_with_questions(tmp_path):
    r, d = setup(tmp_path, input="Acme\nxx\nnl\n\n\n\n\n\n\n\n")
    assert r.returncode == 0 and d == {"company": "Acme", "language": "nl"} and "choose from" in r.stdout
    assert setup(tmp_path / "..", input="Acme\n")[0].returncode == 1


def test_port_in_use_says_so(port, tmp_path):
    env = {**os.environ, "TMPDIR": str(tmp_path)}
    r = subprocess.run([sys.executable, os.path.join(ROOT, "server.py"), "--demo", "--port", str(port)], capture_output=True, text=True, env=env, timeout=30)
    assert r.returncode == 1 and "already in use" in r.stderr and "Traceback" not in r.stderr and not os.listdir(tmp_path)
