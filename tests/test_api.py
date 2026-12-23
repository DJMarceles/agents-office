import json
import urllib.error
import urllib.request

import pytest

from server import serve_in_thread


@pytest.fixture
def base(cfg):
    srv, _t = serve_in_thread(cfg, port=0)
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def get(url):
    with urllib.request.urlopen(url, timeout=5) as r:
        return r.status, r.headers, r.read()


def test_health(base):
    code, _h, body = get(base + "/api/health")
    assert code == 200 and json.loads(body)["ok"] is True and json.loads(body)["widget"] == "off"


def test_state(base):
    code, h, body = get(base + "/api/state")
    data = json.loads(body)
    assert code == 200 and "application/json" in h["Content-Type"]
    assert data["mode"] == "live" and len(data["agents"]) == 2 and data["counts"]["bots"] == 2


def test_index_and_static(base):
    code, h, body = get(base + "/")
    assert code == 200 and b"Agents Office" in body and "text/html" in h["Content-Type"]
    for name, kind in (("app.js", "text/javascript"), ("js/poses.js", "text/javascript"), ("app.css", "text/css"), ("locales/nl.json", "application/json")):
        code, h, _ = get(f"{base}/{name}")
        assert code == 200 and h["Content-Type"] == kind + "; charset=utf-8"


def test_path_traversal_blocked(base):
    with pytest.raises(urllib.error.HTTPError) as e:
        get(base + "/../server.py")
    assert e.value.code == 404
    with pytest.raises(urllib.error.HTTPError) as e:
        get(base + "/%2e%2e/office.config.json")
    assert e.value.code == 404


def test_replay_endpoints(base):
    _c, _h, body = get(base + "/api/replay/sessions")
    data = json.loads(body)
    assert len(data["sessions"]) == 2 and data["recommended"]
    _c, _h, body = get(base + "/api/replay?session=" + data["recommended"])
    rep = json.loads(body)
    assert rep["events"] and rep["id"] == data["recommended"]
    with pytest.raises(urllib.error.HTTPError) as e:
        get(base + "/api/replay?session=nope")
    assert e.value.code == 404


def test_sse_pushes_state(base):
    with urllib.request.urlopen(base + "/api/events?once=1", timeout=5) as r:
        assert "text/event-stream" in r.headers["Content-Type"]
        text = r.read().decode()
    assert text.startswith("event: state\ndata: ")
    payload = json.loads(text.split("data: ", 1)[1].strip())
    assert payload["mode"] == "live"


def test_sse_streams_multiple(base):
    r = urllib.request.urlopen(base + "/api/events", timeout=5)
    seen = 0
    for line in r:
        if line.startswith(b"data: "):
            seen += 1
            if seen == 2:
                break
    r.close()
    assert seen == 2
