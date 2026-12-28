"""Status for the iPhone widget: one small file in the iCloud folder of the Scriptable app, on this Mac.

It holds numbers and, unless you switch that off, the names of projects that wait for you. Never files, commands,
costs or names of other projects. The office itself sends nothing to the internet; iCloud takes the file to your iPhone.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time

from . import i18n, patience

VERSION = 1
SOURCE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "widget")
SCRIPT = "Agents Office.js"
KINDS = ("claude", "codex", "muse", "dots", "grok")
SLOTS = 9                   # status-1.json to status-9.json; the iPhone takes the newest
STUCK_S = 15 * 60           # not sent by iCloud for this long: go on under another file name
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
    def parts(path):
        """The first three lines (colour and icon, yours to change in Scriptable) and the rest."""
        with open(path, "rb") as fh:
            lines = fh.read().split(b"\n", 3)
        return lines[:3], lines[-1]
    done, script = 0, os.path.join(os.path.dirname(folder), SCRIPT)
    ours, pictures = os.path.join(SOURCE, SCRIPT), os.path.join(SOURCE, "images")
    top, new = parts(ours)
    mine, old = parts(script) if os.path.isfile(script) else ([], None)
    if old != new:
        yours = len(mine) == 3 and all(ln.startswith(b"//") for ln in mine) and b"icon-color" in mine[2]
        with open(script, "wb") as fh:
            fh.write(b"\n".join([*(mine if yours else top), new]))
        done += 1
    os.makedirs(os.path.join(folder, "images"), exist_ok=True)
    for name in sorted(os.listdir(pictures)):
        a, b = os.path.join(pictures, name), os.path.join(folder, "images", name)
        if not name.startswith(".") and (not os.path.isfile(b) or os.path.getsize(a) != os.path.getsize(b)):
            shutil.copyfile(a, b)
            done += 1
    return done


ASK_ICLOUD = """ObjC.import('Foundation');
function run(a) {
  const v = Ref();
  $.NSURL.fileURLWithPath(a[0]).getResourceValueForKeyError(v, 'NSURLUbiquitousItemIsUploadedKey', Ref());
  return String(ObjC.unwrap(v[0]));
}"""


def uploaded(path: str) -> bool | None:
    """Did iCloud send the latest version of this file? None = cannot tell (not a Mac, or not an iCloud folder)."""
    try:
        out = subprocess.run(["/usr/bin/osascript", "-l", "JavaScript", "-e", ASK_ICLOUD, path], capture_output=True, text=True, timeout=20).stdout.strip()
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
    return {"1": True, "true": True, "0": False, "false": False}.get(out)


class Widget:
    def __init__(self, cfg: dict, builder, every: float = 120, at_least: float = 600, sent=uploaded):
        self.folder = (cfg.get("widget_dir") or "").rstrip("/") if cfg.get("iphone_widget") is True else ""
        self.accent, self.builder, self.every, self.at_least = cfg.get("accent") or "", builder, every, at_least
        self.waiting, self.last, self.wrote, self.placed = Waiting(), None, 0.0, False
        self.sent, self.slot, self.held, self.stuck, self.alive = sent, 0, None, False, time.time()
        self._status = "waiting for Scriptable" if self.folder else "off"

    @property
    def status(self) -> str:
        """An honest answer for /api/health: no 'ok' when nothing has happened for a while, or when iCloud sends nothing."""
        if self.folder and self.wrote and time.time() - self.alive > STUCK_S:
            return "standing still"
        return "iCloud is stuck" if self._status == "ok" and self.stuck else self._status

    @status.setter
    def status(self, value: str):
        self._status = value

    def path(self) -> str:
        return os.path.join(self.folder, f"status-{self.slot}.json")

    def pick(self):
        """After a restart, go on with the name that was used last."""
        found = []
        for i in range(1, SLOTS + 1):
            try:
                found.append((os.path.getmtime(os.path.join(self.folder, f"status-{i}.json")), i))
            except OSError:
                pass
        self.slot = max(found)[1] if found else 1

    def check(self):
        """Does the status really leave this Mac? If iCloud hangs on a file, only another name helps."""
        if not self.wrote:
            return
        now, sent = time.time(), self.sent(self.path())
        if sent is not False:
            self.held, self.stuck = None, False
        elif self.held is None:
            self.held = now
        elif now - self.held > STUCK_S:
            print(f"iPhone widget: iCloud does not send status-{self.slot}.json, going on under another name", flush=True)
            self.slot, self.held, self.stuck, self.last = self.slot % SLOTS + 1, now, True, None

    def forget_names(self):
        """Names are off: also empty the files that we no longer use, because names may still be in there."""
        for name in ["status.json"] + [f"status-{i}.json" for i in range(1, SLOTS + 1) if i != self.slot]:
            path = os.path.join(self.folder, name)
            if os.path.isfile(path) and os.path.getsize(path) > 2:
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write("{}")

    def write(self) -> bool:
        # we never make the Scriptable folder itself: without it the app is not on the phone, or iCloud does not sync
        if not self.folder:
            return False
        if not os.path.isdir(os.path.dirname(self.folder)):
            self.status, self.last, self.placed = "waiting for Scriptable", None, False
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
        names = names_allowed(self.folder)
        out = summary(st, self.waiting.update(st, alive), names, self.accent)
        body = {k: v for k, v in out.items() if k != "t"}
        if body == self.last and time.time() - self.wrote < self.at_least:
            return False
        os.makedirs(self.folder, exist_ok=True)
        if not self.slot:
            self.pick()
        if not names:
            self.forget_names()
        # Update in place, never replace: to iCloud, replacing means 'old file gone, new file added', and if that clean-up hangs,
        # nothing gets through under that name any more. The iPhone skips a file that is only half there.
        with open(self.path(), "w", encoding="utf-8") as fh:
            fh.write(json.dumps(out, ensure_ascii=False))
        self.last, self.wrote, self.status = body, time.time(), "ok"
        return True

    def round(self):
        try:
            self.check()
            self.write()
        except Exception as exc:  # noqa: BLE001 - the widget must never stop the office
            self.last = None        # write again as soon as it works, so that the status is right again too
            if self._status != type(exc).__name__:
                self.status = type(exc).__name__
                print(f"iPhone widget: writing does not work yet ({self._status})", flush=True)
        self.alive = time.time()

    def run(self):
        def loop():
            while True:
                self.round()
                time.sleep(self.every if self.wrote else 20)
        if self.folder:
            threading.Thread(target=loop, daemon=True).start()
        return self
