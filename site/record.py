#!/usr/bin/env python3
"""Records the sample office (server.py --demo) into plain JSON files, so the online demo needs no server.

Everything comes from office/demo.py: invented projects in a temporary folder. The home folder points there as well, so your
own logs, projects and settings cannot end up in a recording.

Usage: python3 site/record.py <output folder> <language> [seconds]
"""
import datetime as dt
import json
import os
import re
import sys
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
out, lang = os.path.abspath(sys.argv[1]), sys.argv[2]
seconds = int(sys.argv[3]) if len(sys.argv) > 3 else 180
os.environ["OFFICE_LANG"] = lang
os.environ["TZ"] = "UTC"
time.tzset()

import server  # noqa: E402
from office import demo, i18n  # noqa: E402
from office.replay import list_sessions, load_parallel, load_replay, load_timeline  # noqa: E402
from office.state import StateBuilder  # noqa: E402
from office.stats import FACTORS, REVIEWS  # noqa: E402

STEP, DAYS, SESSIONS = 2, 30, 12
sample = demo.Sample()
i18n.set_language(lang)
folder = os.path.basename(sample.home)


def clean(text: str) -> str:
    """The temporary folder of this recording becomes a neutral one."""
    return re.sub(r"(-tmp-|/tmp/)?" + re.escape(folder), lambda m: "-Users-you" if m.group(1) == "-tmp-" else "/Users/you" if m.group(1) else "you", text)


def write(name: str, data):
    os.makedirs(out, exist_ok=True)
    text = clean(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    with open(os.path.join(out, name), "w", encoding="utf-8") as fh:
        fh.write(text)
    print(f"{name}: {len(text) // 1024} KB", flush=True)


builder = StateBuilder(sample.cfg)
state = builder.get(0)
while not builder.stats.ready or not builder.get(0)["stats"].get("total"):
    time.sleep(0.5)

# Somebody finishes, waits for you, and goes on after your answer: that is what the office is for.
script = [(0.12, "finish", 1), (0.40, "resume", 1), (0.50, "finish", 5), (0.80, "resume", 5)]
staff = list(sample.live)
begin = time.time()


def direct():
    for at, what, i in script:
        time.sleep(max(0, begin + at * seconds - time.time()))
        log = staff[i % len(staff)]
        now = time.time()
        if what == "finish":
            sample.live.remove(log)
            time.sleep(1.2)                       # the other thread may still be writing
            if log.call:
                log.result(time.time())
            log.answer(time.time() + 0.01)
        else:
            log.prompt(now)
            log.tool(now + 0.01)
        log.flush()
        if what == "resume":
            sample.live.append(log)


threading.Thread(target=direct, daemon=True).start()

frames, last, seen = [], {}, {}
while time.time() < begin + seconds:
    t0 = time.time()
    st = json.loads(json.dumps(builder.get(0), ensure_ascii=False))
    agents = st.pop("agents")
    frame = {"d": round(t0 - begin, 1), "s": {k: v for k, v in st.items() if last.get(k) != v}, "o": [a["id"] for a in agents], "a": [a for a in agents if seen.get(a["id"]) != a]}
    last, seen = st, {**seen, **{a["id"]: a for a in agents}}
    frames.append(frame)
    time.sleep(max(0, t0 + STEP - time.time()))

today = dt.date.today()
first = today - dt.timedelta(DAYS - 1)
ids = {p["id"] for p in builder.stats.hours(first, today, set())["projects"]}
hours = builder.stats.hours(first, today, ids)
spans = {}
for e in builder.stats.book.logs.values():
    pid = builder.stats.project_id(e["k"])
    midnight = time.mktime(first.timetuple())
    own = [[round(a / 1000 - midnight), round(b / 1000 - midnight)] for a, b in e["iv"] if b / 1000 > midnight]
    if own:
        spans.setdefault(pid, []).append(own)
costs = [builder.stats.costs.report(first + dt.timedelta(i), first + dt.timedelta(i), ids) for i in range(DAYS)]
options = {}
for f in FACTORS:
    for r in REVIEWS:
        builder.stats.set_option("factor", f)
        builder.stats.set_option("review", r)
        options[f"{f}/{r}"] = builder.stats.result["compare"]

sessions = list_sessions(sample.cfg)
sessions["sessions"] = sessions["sessions"][:SESSIONS]
if sessions.get("recommended") not in {s["id"] for s in sessions["sessions"]}:
    sessions["recommended"] = None
write("live.json", {"t": begin, "today": today.isoformat(), "seconds": seconds, "ui": server.ui_settings(sample.cfg), "options": options, "frames": frames})
write("leave.json", builder.leave.listing(builder.get(0)))
write("hours.json", {"hours": hours, "spans": spans, "costs": costs, "prices": builder.stats.costs.settings()})
write("replay.json", {"sessions": sessions, "parallel": load_parallel(sample.cfg), "timeline": load_timeline(sample.cfg, hours=168),
                      "single": {s["id"]: load_replay(sample.cfg, s["id"]) for s in sessions["sessions"]}})
sample.close()
os._exit(0)
