"""Status for the iPhone widget: one small file in the iCloud folder of the Scriptable app, on this Mac.

It holds numbers and, unless you switch that off, the names of projects that wait for you. Never files, commands,
costs or names of other projects. The office itself sends nothing to the internet; iCloud takes the file to your iPhone.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time

from . import i18n, patience

VERSION = 1
SOURCE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "widget")
SCRIPT = "Agents Office.js"
KINDS = ("claude", "codex", "muse", "dots", "grok")
KEEP_WAITING_S = 3 * 3600   # the office sends an agent on a break after 15 minutes; on your phone it keeps waiting until you respond


def kind_of(a: dict) -> str:
    """Which figure to draw. Bots with a name of their own share one figure."""
    if a.get("kind") in ("claude", "codex"):
        return a["kind"]
    who = f"{a.get('id')} {a.get('name')}".lower()
    return next((k for k in KINDS[2:] if k in who), "muse")


class Waiting:
    """Remembers who waits for you, also when the office has already sent that agent on a break."""

    def __init__(self):
        self.seen: dict[str, dict] = {}

    def update(self, st: dict, alive: set) -> list[dict]:
        now, everyone = st["now"], st["agents"] + st.get("offstage", []) + st["bots"]
        status = {a["id"]: a["status"] for a in everyone}
        for a in everyone:
            if a["status"] == "waiting":
                self.seen[a["id"]] = {"id": a["id"], "kind": kind_of(a), "since": a.get("last_t") or now,
                                      "name": a.get("project_name") or (a.get("name") if a.get("kind") == "bot" else None) or i18n.t("No project")}
        for i, w in list(self.seen.items()):
            here = status.get(i)
            too_long = now - w["since"] > KEEP_WAITING_S
            if here == "active" or here != "waiting" and (too_long or i not in alive):     # back at work, given up, or closed
                del self.seen[i]
        return sorted(self.seen.values(), key=lambda w: w["since"])


def script_texts() -> dict:
    """The translations the script needs, so that the phone speaks the language of your office."""
    with open(os.path.join(SOURCE, SCRIPT), encoding="utf-8") as fh:
        keys = re.findall(r'\bT\("([^"]+)"', fh.read())
    return {k: i18n.messages()[k] for k in keys if k in i18n.messages()}


def summary(st: dict, waiting: list[dict], names: bool, accent: str = "") -> dict:
    """Built from separate, named fields, so that a new field in the state of the office can never leak along by itself."""
    held = {w["id"] for w in waiting}
    who = {k: [0, 0, 0] for k in KINDS}
    for w in waiting:
        who[w["kind"]][0] += 1
    for a in st["agents"] + st.get("offstage", []) + st["bots"]:
        if a["id"] not in held and a["status"] in ("active", "idle"):
            who[kind_of(a)][1 if a["status"] == "active" else 2] += 1
    days = [{"d": d["day"], "h": d["hours"]} for d in ((st.get("stats") or {}).get("days") or [])[-7:]]
    out = {"v": VERSION, "t": int(st["now"]), "working": sum(v[1] for v in who.values()), "waiting": len(waiting),
           "paused": sum(v[2] for v in who.values()), "who": who, "oldest": int(waiting[0]["since"]) if waiting else None,
           "hours": {"today": days[-1]["h"] if days else 0, "days": days}, "waiting_for": [],
           "accent": accent, "lang": i18n.language(), "texts": script_texts()}
    if names:
        per: dict = {}
        for w in waiting:
            per.setdefault(str(w["name"])[:40], int(w["since"]))
        out["waiting_for"] = [{"name": n, "since": t} for n, t in list(per.items())[:6]]
    return out


def names_allowed(folder: str) -> bool:
    """The switch on the phone. When in doubt (the file cannot be read) no names."""
    path = os.path.join(folder, "choice.json")
    if not os.path.exists(path):
        return not os.path.exists(os.path.join(folder, ".choice.json.icloud"))   # not downloaded yet: no names for now
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh).get("names") is True
    except (OSError, ValueError, AttributeError):
        return False


def install(folder: str) -> int:
    """Puts the script and the pictures in the Scriptable folder if they are missing or older. Returns the number of files copied."""
    def body(path):
        with open(path, "rb") as fh:
            return fh.read().split(b"\n", 3)[-1]     # the first three lines (colour and icon) are yours to change in Scriptable
    done, script = 0, os.path.join(os.path.dirname(folder), SCRIPT)
    ours, pictures = os.path.join(SOURCE, SCRIPT), os.path.join(SOURCE, "images")
    if not os.path.isfile(script) or body(script) != body(ours):
        shutil.copyfile(ours, script)
        done += 1
    os.makedirs(os.path.join(folder, "images"), exist_ok=True)
    for name in sorted(os.listdir(pictures)):
        a, b = os.path.join(pictures, name), os.path.join(folder, "images", name)
        if not name.startswith(".") and (not os.path.isfile(b) or os.path.getsize(a) != os.path.getsize(b)):
            shutil.copyfile(a, b)
            done += 1
    return done


class Widget:
    def __init__(self, cfg: dict, builder, every: float = 120, at_least: float = 600):
        self.folder = (cfg.get("widget_dir") or "").rstrip("/") if cfg.get("iphone_widget") is True else ""
        self.accent, self.builder, self.every, self.at_least = cfg.get("accent") or "", builder, every, at_least
        self.waiting, self.last, self.wrote, self.placed = Waiting(), None, 0.0, False
        self.status = "waiting for Scriptable" if self.folder else "off"

    def write(self) -> bool:
        # we never make the Scriptable folder itself: without it the app is not on the phone, or iCloud does not sync
        if not self.folder or not os.path.isdir(os.path.dirname(self.folder)):
            return False
        st = self.builder.get()
        with patience.watched("widget", self.folder):     # macOS may first ask you about iCloud Drive
            return self._write(st)

    def _write(self, st: dict) -> bool:
        if not self.placed:
            install(self.folder)
            self.placed = True
        if (st.get("stats") or {}).get("loading"):
            return False
        alive = {i for i, p in self.builder.priv.get("agents", {}).items() if p.get("pid")}
        alive |= {a["id"] for a in st["agents"] + st["bots"] if a.get("place") == "cloud"}
        out = summary(st, self.waiting.update(st, alive), names_allowed(self.folder), self.accent)
        body = {k: v for k, v in out.items() if k != "t"}
        if body == self.last and time.time() - self.wrote < self.at_least:
            return False
        os.makedirs(self.folder, exist_ok=True)
        path = os.path.join(self.folder, "status.json")
        with open(path + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(out, fh, ensure_ascii=False)
        os.replace(path + ".tmp", path)
        self.last, self.wrote, self.status = body, time.time(), "ok"
        return True

    def run(self):
        def loop():
            while True:
                try:
                    self.write()
                except Exception as exc:  # noqa: BLE001 - the widget must never stop the office
                    if self.status != type(exc).__name__:
                        self.status = type(exc).__name__
                        print(f"iPhone widget: writing does not work yet ({self.status})", flush=True)
                time.sleep(self.every if self.wrote else 20)
        if self.folder:
            threading.Thread(target=loop, daemon=True).start()
        return self
