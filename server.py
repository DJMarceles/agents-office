#!/usr/bin/env python3
"""Agents Office: local server (Python standard library only).

Usage:  python3 server.py [--demo] [--port 8765] [--config my.json]
"""
from __future__ import annotations

import argparse
import base64
import errno
import hashlib
import ipaddress
import json
import os
import re
import signal
import sys
import threading
import time
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)

from office import __version__, external, i18n, opener, patience  # noqa: E402
from office.config import load_config  # noqa: E402
from office.replay import list_sessions, load_parallel, load_replay, load_timeline  # noqa: E402
from office.state import StateBuilder  # noqa: E402
from office.widget import Widget  # noqa: E402

WEB = os.path.join(ROOT, "web")
OFFICE_ID = hashlib.sha256(os.path.realpath(ROOT).encode()).hexdigest()[:12]      # which copy is answering? The Mac app compares this with its own folder
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8"}      # the only kinds of file in web/
LOCALE = {"en": "en-GB", "nl": "nl-NL"}
LOGO_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml"}
MAX_BODY = {"/api/hours": 20000, "/api/costs": 20000, "/api/prices": 200000, "/api/leave": 2000}


def is_loopback(host: str | None) -> bool:
    """Only names and addresses that can never leave this computer."""
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host or "").is_loopback
    except ValueError:
        return False


def _csp() -> str:
    """The page may only load from this server. The one inline script (the import map) is allowed by its hash."""
    try:
        with open(os.path.join(WEB, "index.html"), encoding="utf-8") as fh:
            inline = re.findall(r"<script type=\"importmap\">(.*?)</script>", fh.read(), re.S)
    except OSError:
        inline = []
    hashes = "".join(f" 'sha256-{base64.b64encode(hashlib.sha256(x.encode()).digest()).decode()}'" for x in inline)
    return (f"default-src 'self'; script-src 'self'{hashes}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


def ui_settings(cfg) -> dict:
    """Everything the browser needs to know about your settings. No paths, no keys."""
    lang = i18n.language()
    return {"lang": lang, "locale": cfg.get("locale") or LOCALE.get(lang, lang), "tz": cfg.get("timezone") or "",
            "currency": cfg["currency"], "vat": cfg.get("vat_percent") or 0, "company": str(cfg["company"])[:60], "accent": cfg["accent"],
            "logo": logo_type(cfg) is not None, "sample": bool(cfg.get("sample")), "messages": i18n.messages()}


def logo_type(cfg) -> str | None:
    path = cfg.get("logo_file") or ""
    return LOGO_TYPES.get(os.path.splitext(path)[1].lower()) if path and os.path.isfile(path) else None


def icon(cfg) -> bytes:
    letter = next((c for c in str(cfg["company"]).upper() if c.isalnum()), "A")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="{cfg["accent"]}"/>'
            f'<text x="16" y="22.5" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="19" fill="#fff">{letter}</text></svg>').encode()


def make_handler(cfg, builder: StateBuilder):
    started, csp = time.time(), _csp()

    class Handler(BaseHTTPRequestHandler):
        server_version = "AgentsOffice/" + __version__
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):  # silent unless asked for
            if cfg.get("verbose"):
                sys.stderr.write("[office] " + fmt % args + "\n")

        def _send(self, code, body: bytes, ctype="application/json; charset=utf-8"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self._guard_headers()
            if self.close_connection:
                self.send_header("Connection", "close")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _guard_headers(self):
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Content-Security-Policy", csp)

        def _host_ok(self) -> bool:
            """A website can point its own name at 127.0.0.1 (DNS rebinding). The browser then still sends that name here, so we refuse it."""
            try:
                return is_loopback(urlparse("http://" + (self.headers.get("Host") or "")).hostname)
            except ValueError:
                return False

        def _json(self, obj, code=200):
            self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

        def do_HEAD(self):
            self.do_GET()

        def _length(self) -> int:
            """Length of the body, or -1 if we cannot tell where it ends."""
            n = self.headers.get_all("Content-Length") or ["0"]
            return int(n[0]) if len(n) == 1 and re.fullmatch(r"[0-9]{1,9}", n[0]) and not self.headers.get("Transfer-Encoding") else -1

        def do_GET(self):
            if self._length():      # a body we do not read must never be taken for the next request
                self.close_connection = True
            if not self._host_ok():
                return self._json({"error": "no access"}, 403)
            url = urlparse(self.path)
            path = url.path
            qs = parse_qs(url.query)
            try:
                if path == "/api/health":
                    return self._json({"ok": True, "version": __version__, "office": OFFICE_ID, "uptime": round(time.time() - started, 1),
                                       "widget": builder.widget.status, "blocked": patience.waiting()})
                if path == "/api/ui":
                    return self._json(ui_settings(cfg))
                if path == "/api/icon":
                    return self._send(200, icon(cfg), "image/svg+xml; charset=utf-8")
                if path == "/api/logo" and logo_type(cfg):
                    with open(cfg["logo_file"], "rb") as fh:
                        return self._send(200, fh.read(), logo_type(cfg))
                if path == "/api/state":
                    return self._json(builder.get())
                if path == "/api/events":
                    return self._sse()
                if path == "/api/replay/sessions":
                    return self._json(list_sessions(cfg))
                if path == "/api/replay":
                    mode = (qs.get("mode") or [""])[0]
                    if mode == "parallel":
                        return self._json(load_parallel(cfg))
                    if mode == "timeline":
                        try:
                            hours = min(24 * 3650, max(1.0, float((qs.get("hours") or ["168"])[0])))
                        except ValueError:
                            hours = 168.0
                        return self._json(load_timeline(cfg, hours=hours))
                    if mode:
                        return self._json({"error": "unknown replay mode"}, 400)
                    sid = (qs.get("session") or [""])[0]
                    data = load_replay(cfg, sid) if sid else None
                    if data is None:
                        return self._json({"error": "session not found"}, 404)
                    return self._json(data)
                if path.startswith("/api/"):
                    return self._json({"error": "unknown endpoint"}, 404)
                return self._static(path)
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception as exc:  # pragma: no cover - last safety net
                try:
                    self._json({"error": type(exc).__name__}, 500)
                except OSError:
                    pass

        def do_POST(self):
            """Only: name a project, put it in a category or a kind of space, mark it as done, choose an assumption, ask for hours, or bring a window to the front. Other websites in your browser may not do this."""
            # One POST per connection. Otherwise a website could hide a second request in the part of the body that we do not read,
            # and write the Host and Origin of that one itself.
            self.close_connection = True
            try:
                self._post()
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception as exc:  # noqa: BLE001 - last safety net, as in do_GET
                try:
                    self._json({"error": type(exc).__name__}, 500)
                except OSError:
                    pass

        def _post(self):
            origin, host = self.headers.get("Origin") or "", self.headers.get("Host") or ""
            if not self._host_ok() or origin != "http://" + host \
                    or (self.headers.get("Content-Type") or "").split(";")[0] != "application/json":
                return self._json({"error": "no access"}, 403)
            n = self._length()
            if not 0 <= n <= MAX_BODY.get(self.path, 500):
                return self._json({"error": "too large"}, 413)
            try:
                body = json.loads(self.rfile.read(n)) if n else {}
            except ValueError:
                return self._json({"error": "no valid JSON"}, 400)
            if self.path == "/api/open" and isinstance(body, dict):
                if cfg.get("sample"):
                    return self._json({"ok": False, "text": i18n.t("Sample data: there is no real window behind this agent.")})
                builder.get()
                try:
                    if "back" in body:
                        return self._json({"ok": True, "text": builder.recall(body.get("back"), body.get("session"))})
                    return self._json({"ok": True, "text": opener.handle(builder.priv, body)})
                except opener.OpenError as exc:
                    return self._json({"ok": False, "text": str(exc)})
            if self.path == "/api/leave" and builder.leave and isinstance(body, dict):      # empty = the list; otherwise keep your choice first
                ok = not body
                if set(body) == {"done"} or set(body) == {"undo"}:
                    ok = builder.leave.mark(body.get("done") or body.get("undo"), "done" in body)
                elif set(body) == {"name", "url"}:
                    ok = builder.leave.add(body["name"], body["url"])
                return self._json({"ok": ok, **builder.leave.listing(builder.get(0 if body else 1.0))}, 200 if ok else 400)
            if self.path == "/api/connections":   # secret links per bot: only for the office itself, never in /api/state
                return self._json({"bots": external.bot_links(cfg) if cfg.get("cloud") else []})
            if self.path == "/api/cloud-link" and builder.stats and isinstance(body, dict):
                ok = builder.stats.clouds.choose(str(body.get("group")), str(body.get("project") or ""))
                return self._json({"ok": ok}, 200 if ok else 400)
            if self.path == "/api/project" and isinstance(body, dict):      # your own name or kind of space
                keys = set(body) - {"project"}
                ok = keys in ({"name"}, {"space"}) and builder.change(str(body.get("project")), **{k: body[k] for k in keys})
                return self._json({"ok": bool(ok), "stats": builder.stats.result if builder.stats else None}, 200 if ok else 400)
            if self.path == "/api/prices" and builder.stats and isinstance(body, dict):   # empty = ask, filled = save
                ok = not body or builder.stats.costs.save_settings(body)
                return self._json({"ok": ok, **builder.stats.costs.settings()}, 200 if ok else 400)
            if self.path in ("/api/hours", "/api/costs") and builder.stats and isinstance(body, dict):
                try:
                    first, last = (date.fromisoformat(str(body.get(k))) for k in ("from", "to"))
                    last + timedelta(1)                       # the very last day of the calendar has no next day
                except (ValueError, OverflowError):
                    return self._json({"error": i18n.t("Choose a valid period")}, 400)
                if not 0 <= (last - first).days <= 1100:
                    return self._json({"error": i18n.t("Choose a period of at most three years")}, 400)
                picked = body.get("projects")
                picked = {str(p) for p in picked} if isinstance(picked, list) else set()
                return self._json((builder.stats.hours if self.path == "/api/hours" else builder.stats.costs.report)(first, last, picked))
            if self.path not in ("/api/category", "/api/option") or not builder.stats or not isinstance(body, dict):
                return self._json({"error": "unknown endpoint"}, 404)
            ok = builder.stats.set_option(str(body.get("name")), body.get("value")) if self.path == "/api/option" else builder.stats.choose(str(body.get("project")), str(body.get("category")))
            return self._json({"ok": ok, "stats": builder.stats.result}, 200 if ok else 400)

        def _static(self, path):
            rel = "index.html" if path in ("", "/") else path.lstrip("/")
            full = os.path.realpath(os.path.join(WEB, rel))
            if not full.startswith(os.path.realpath(WEB) + os.sep) or not os.path.isfile(full):
                return self._send(404, b"Not found", "text/plain; charset=utf-8")
            with open(full, "rb") as fh:
                self._send(200, fh.read(), TYPES.get(os.path.splitext(full)[1], "application/octet-stream"))

        def _sse(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "keep-alive")
            self._guard_headers()
            self.end_headers()
            interval = float(cfg.get("sse_interval", 2))
            once = "once" in (parse_qs(urlparse(self.path).query))
            try:
                while True:
                    payload = json.dumps(builder.get(), ensure_ascii=False)
                    self.wfile.write(f"event: state\ndata: {payload}\n\n".encode("utf-8"))
                    self.wfile.flush()
                    if once:
                        break
                    time.sleep(interval)
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            self.close_connection = True

    return Handler


def make_server(cfg, port=None, host=None) -> ThreadingHTTPServer:
    host = host or cfg.get("host") or "127.0.0.1"
    if not is_loopback(host):
        raise SystemExit(f"Agents Office refuses to listen on {host}: everyone on that network could then read your projects.\n"
                         "Use 127.0.0.1. To show the office to someone else, share your screen in privacy mode.")
    i18n.set_language(cfg.get("language"))
    srv = ThreadingHTTPServer((host, cfg.get("port") if port is None else port), None)      # first the port: the count and the widget write files
    try:
        builder = StateBuilder(cfg)
        builder.widget = Widget(cfg, builder)
        srv.RequestHandlerClass = make_handler(cfg, builder)
    except BaseException:
        srv.server_close()
        raise
    srv.daemon_threads = True
    builder.widget.run()
    return srv


def serve_in_thread(cfg, port=0):
    srv = make_server(cfg, port=port)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, t


def main(argv=None):
    ap = argparse.ArgumentParser(description="Agents Office: see your AI agents at work")
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--host", default=None)
    ap.add_argument("--config", default=None)
    ap.add_argument("--demo", action="store_true", help="invented projects, none of your own data")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args(argv)
    sample = None
    if args.demo:
        from office import demo
        sample = demo.Sample()
        cfg = sample.cfg
    else:
        cfg = load_config(args.config)
    if args.verbose:
        cfg["verbose"] = True
    port = args.port if args.port is not None else int(cfg.get("port", 8765))
    host = args.host or cfg.get("host", "127.0.0.1")
    try:
        srv = make_server(cfg, port=port, host=host)
    except BaseException as exc:
        if sample:
            sample.close()
        if isinstance(exc, OSError) and exc.errno == errno.EADDRINUSE:
            raise SystemExit(f"Port {port} is already in use, perhaps by another Agents Office. Try: python3 server.py --port {port + 1}")
        raise
    print(f"Agents Office runs on http://{host}:{port}  (stop: Ctrl+C)" + ("\nSample data: all projects are invented." if sample else ""), flush=True)
    for sig in (signal.SIGTERM, getattr(signal, "SIGHUP", None)):   # closing the window counts as stopping
        if sig:
            signal.signal(sig, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        for sig in (signal.SIGINT, signal.SIGTERM):   # a second signal must not interrupt the clean-up
            signal.signal(sig, signal.SIG_IGN)
        srv.server_close()
        if sample:
            sample.close()


if __name__ == "__main__":
    main()
