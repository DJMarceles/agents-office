"""Usage book: which models worked on a project each day and how many tokens that took, kept permanently.

Only time, model and counts come out of the logs; no text. The count per day stays for good. The separate answers are kept
for 62 days, so that the same answer in a resumed or copied session does not count twice.
  Claude Code: one answer is often on several lines with the same message and request number; the highest count wins.
  Codex: new versions write a token_usage_record per answer. Older ones write token_count; of those last_token_usage
  counts and not the running total. Input from the cache is part of the input there and is subtracted.
Cloud work and separate bots are not in these logs and are therefore missing.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import sqlite3
import threading
import time

from .events import parse_ts
from .hours import CLAUDE_KEEPS, log_id

RAW_DAYS = 62
WAIT = 10                           # seconds to wait when a second office is just writing
RETRY = 60                          # seconds before a book that would not open is tried again
GAP = 28 * 86400                    # off for longer than this: Claude Code may have deleted logs in the meantime
_CHUNK = 4 << 20
COUNTS = ("input", "output", "read", "write5", "write60")   # input without cache, output, cache read, cache write short and long
_SCHEMA = """
create table if not exists log (id integer primary key, name text unique, k text, source text, sub integer, off integer, state text);
create table if not exists model (id integer primary key, name text unique);
create table if not exists answer (id blob primary key, t integer, day text, log integer, model integer, fast integer, size integer,
  input integer, output integer, read integer, write5 integer, write60 integer) without rowid;
create index if not exists answer_t on answer (t);
create table if not exists day (day text, log integer, model integer, fast integer, size integer, n integer,
  input integer, output integer, read integer, write5 integer, write60 integer, primary key (day, log, model, fast, size)) without rowid;
create table if not exists info (name text primary key, value text);
"""


def _int(v) -> int:
    return v if type(v) is int and v > 0 else 0


def size_class(prompt: int) -> int:
    """Limits above which providers charge a higher rate: 100,000 and 272,000 tokens of input."""
    return (prompt > 100_000) + (prompt > 272_000)


def claude_answer(o: dict):
    m = o.get("message")
    u = m.get("usage") if isinstance(m, dict) and o.get("type") == "assistant" else None
    if not isinstance(u, dict) or not isinstance(m.get("model"), str) or m["model"].startswith("<"):
        return None
    made = _int(u.get("cache_creation_input_tokens"))
    split = u.get("cache_creation") if isinstance(u.get("cache_creation"), dict) else {}
    long = min(made, _int(split.get("ephemeral_1h_input_tokens")))
    who = f"{m.get('id')}|{o.get('requestId')}" if m.get("id") else str(o.get("uuid") or "")
    return who and ("c|" + who, m["model"], int(u.get("speed") == "fast"),
                    (_int(u.get("input_tokens")), _int(u.get("output_tokens")), _int(u.get("cache_read_input_tokens")), made - long, long))


def _codex_counts(u: dict):
    total, cached = _int(u.get("input_tokens")), _int(u.get("cached_input_tokens"))
    cached = min(cached, total)
    made = min(_int(u.get("cache_write_input_tokens")), total - cached)
    return total - cached - made, _int(u.get("output_tokens")), cached, made, 0


def codex_answer(o: dict, st: dict, name: str, t: float):
    """st remembers what came earlier in this log: model, speed, and whether this is a fork that first repeats old work."""
    p, kind = o.get("payload"), o.get("type")
    if not isinstance(p, dict):
        return None
    if kind == "session_meta":
        if "start" not in st:
            st["start"], st["copy"] = t, bool(p.get("forked_from_id"))
            st["last"] = t
        return None
    if st.get("copy"):
        # the start of a fork is a copy of the older session: old timestamps, or everything within a second of each other
        if t <= st["start"] or t - max(st["last"], st["start"]) <= 1:
            st["last"] = max(st["last"], t)
            old = True
        else:
            st["copy"] = old = False
    else:
        old = False
    if kind == "turn_context" and isinstance(p.get("model"), str):
        st["model"] = p["model"]
    if kind == "event_msg" and p.get("type") == "thread_settings_applied" and isinstance(p.get("thread_settings"), dict):
        st["fast"] = {"fast": 1, "priority": 1, "ultrafast": 2}.get(p["thread_settings"].get("service_tier"), 0)
    if kind == "token_usage_record" and isinstance(p.get("usage"), dict):
        c = _codex_counts(p["usage"])
        if old or not any(c):
            return None
        # if this answer was already counted from a token_count line just before it, it keeps that number
        before = st.pop("counted", None) if not st.get("record") else None
        st["record"] = True
        who = before[0] if before and before[1] == list(c) else f"x|{p.get('response_id') or name + str(t)}"
        return who, str(p.get("model") or st.get("model") or "unknown"), st.get("fast", 0), c
    if kind == "event_msg" and p.get("type") == "token_count" and isinstance(p.get("info"), dict):
        info = p["info"]
        total = info.get("total_token_usage") if isinstance(info.get("total_token_usage"), dict) else None
        last = info.get("last_token_usage") if isinstance(info.get("last_token_usage"), dict) else None
        mark = json.dumps(total or last, sort_keys=True)
        before, st["total"] = st.get("total"), total or st.get("total")
        same, st["mark"] = mark == st.get("mark"), mark
        if old or same or st.get("record"):
            return None
        if last is None and total:
            last = {k: _int(v) - _int((before or {}).get(k)) for k, v in total.items() if type(v) is int}
        c = _codex_counts(last or {})
        if not any(c):
            return None
        st["counted"] = [f"x|{name}|{t}|{mark}", list(c)]
        return st["counted"][0], st.get("model") or "unknown", st.get("fast", 0), c
    return None


class UsageBook:
    def __init__(self, folder: str):
        self.path = os.path.join(folder, "usage.db") if folder else ""
        self.lock = threading.Lock()
        self.db = None
        self.seen: dict = {}      # path -> (size, project), so that unchanged logs cost nothing
        self.tried = 0.0
        if folder:
            os.makedirs(folder, exist_ok=True)
            self.ready()
        self.missed = False       # a log could not be read this round: do not close off old days yet, or its old usage never counts

    def ready(self) -> bool:
        """Opens the book; if that fails it is tried again every minute, so that a short lock does not stop the count for weeks."""
        if self.db or not self.path or time.time() - self.tried < RETRY:
            return bool(self.db)
        self.tried = time.time()
        try:
            if not os.path.exists(self.path) or not os.path.getsize(self.path):
                self._restore()                     # the book is gone but yesterday's copy is not: never start empty then
            for last_try in (False, False, True):
                try:
                    self._open()
                    break
                except sqlite3.OperationalError:    # busy or impossible to open is something else than broken: hands off
                    raise
                except sqlite3.DatabaseError:
                    if last_try:
                        raise
                    # never write over a damaged book: put it aside and continue from yesterday's copy
                    self._aside(self.path)
                    if not self._restore():         # no copy, or it was damaged as well: start a new book from the logs that are still there
                        self._aside(self.copy)
        except (OSError, sqlite3.DatabaseError) as exc:
            print(f"Usage book cannot be opened right now: {exc}", flush=True)
        return bool(self.db)

    def _restore(self) -> bool:
        """Puts yesterday's copy in place, if there is a sound one."""
        if not os.path.exists(self.copy):
            return False
        tmp = self.path + ".tmp"
        with open(self.copy, "rb") as a, open(tmp, "wb") as b:
            b.write(a.read())
        db = sqlite3.connect(tmp)
        try:
            sound = db.execute("pragma integrity_check").fetchone()[0] == "ok"
        except sqlite3.OperationalError:
            raise
        except sqlite3.DatabaseError:
            sound = False
        finally:
            db.close()
        if sound:
            self._aside(self.path)                  # leftovers of the old book do not belong to this one
            os.replace(tmp, self.path)
        else:
            os.remove(tmp)
        return sound

    @staticmethod
    def _aside(path: str):
        stamp = time.time_ns()
        for end in ("", "-wal", "-shm", "-journal"):
            if os.path.exists(path + end):
                os.replace(path + end, f"{path}.broken-{stamp}{end}")

    @property
    def copy(self) -> str:
        return self.path[:-3] + ".copy.db"

    def _open(self):
        db = sqlite3.connect(self.path, check_same_thread=False, timeout=WAIT)
        try:
            if db.execute("pragma integrity_check").fetchone()[0] != "ok":
                raise sqlite3.DatabaseError("damaged")
            db.executescript(_SCHEMA)
        except sqlite3.DatabaseError:
            db.close()
            raise
        self.missed = True                          # opened halfway through a round: earlier logs were not counted
        self.db, self.seen = db, {}                 # it may be yesterday's copy: compare every log with it again

    def _damaged(self):
        """The book turned out to be damaged while the office runs: close it, so that the next round continues from the copy."""
        with self.lock:
            db, self.db, self.tried = self.db, None, 0.0
            if db:
                db.close()

    def info(self, name: str, value=None):
        if value is not None:
            self.db.execute("insert or replace into info values (?, ?)", (name, json.dumps(value)))
            return value
        r = self.db.execute("select value from info where name = ?", (name,)).fetchone()
        return json.loads(r[0]) if r else None

    def _model(self, name: str) -> int:
        self.db.execute("insert or ignore into model (name) values (?)", (name[:80],))
        return self.db.execute("select id from model where name = ?", (name[:80],)).fetchone()[0]

    def _add(self, log: int, t: float, answer):
        who, model, fast, counts = answer
        key = hashlib.blake2b(who.encode(), digest_size=12).digest()
        old = self.db.execute("select day, log, model, fast, size, input, output, read, write5, write60 from answer where id = ?", (key,)).fetchone()
        if old:
            more = [max(a - b, 0) for a, b in zip(counts, old[5:])]
            if any(more):
                add = "input=input+?, output=output+?, read=read+?, write5=write5+?, write60=write60+?"
                self.db.execute(f"update answer set {add} where id = ?", (*more, key))
                self.db.execute(f"update day set {add} where day=? and log=? and model=? and fast=? and size=?", (*more, *old[:5]))
            return
        day = time.strftime("%Y-%m-%d", time.localtime(t))
        place = (day, log, self._model(model), fast, size_class(counts[0] + counts[2] + counts[3] + counts[4]))
        self.db.execute("insert into answer values (?,?,?,?,?,?,?,?,?,?,?,?)", (key, int(t), *place, *counts))
        self.db.execute("insert into day values (?,?,?,?,?,1,?,?,?,?,?) on conflict (day, log, model, fast, size) do update set n=n+1, input=input+excluded.input, "
                        "output=output+excluded.output, read=read+excluded.read, write5=write5+excluded.write5, write60=write60+excluded.write60", (*place, *counts))

    def read(self, f: dict, key: str | None):
        """Reads what was added since last time. Position and counts go into the book together, or neither does."""
        try:
            self._watched(self._read, f, key)
        except Exception:
            self.missed = True
            raise

    def done(self, now: float):
        """After every round: clear out separate answers, remember gaps and make a copy once a day."""
        self._watched(self._done, now)

    def _watched(self, step, *args):
        try:
            step(*args)
        except sqlite3.DatabaseError as exc:
            if type(exc) is sqlite3.DatabaseError:  # busy or a full disk has a type of its own and says nothing about the book
                self._damaged()
            raise

    def _read(self, f: dict, key: str | None):
        if not self.ready():
            self.missed = True
            return
        if self.seen.get(f["path"]) == (f["size"], key):
            return
        name = log_id(f["path"])
        with self.lock, self.db:
            r = self.db.execute("select id, off, state, k from log where name = ?", (name,)).fetchone()
            if r is None:
                r = (self.db.execute("insert into log (name, k, source, sub, off, state) values (?,?,?,?,0,'{}')", (name, key, f["source"], int(f["sub"]))).lastrowid, 0, "{}", key)
            lid, off, st, had = r[0], r[1], json.loads(r[2]), r[3]
            if off == f["size"] and had == key:
                self.seen[f["path"]] = (f["size"], key)
                return
            if off > f["size"]:
                off, st = 0, {}              # the log was written anew; answers that were already there are recognised
            closed = self.info("closed") or 0
            with open(f["path"], "rb") as fh:
                fh.seek(off)
                while True:
                    lines = fh.readlines(_CHUNK)
                    if not lines:
                        break
                    for ln in lines:
                        if not ln.endswith(b"\n"):
                            break
                        off += len(ln)
                        if f["source"] == "claude" and b'"usage"' not in ln or f["source"] != "claude" and not st.get("copy") and not any(
                                w in ln for w in (b'"session_meta"', b'"turn_context"', b'"token_count"', b'"token_usage_record"', b'"thread_settings_applied"')):
                            continue
                        try:
                            o = json.loads(ln)
                            t = parse_ts(o.get("timestamp"))
                            if not t:
                                continue
                            a = claude_answer(o) if f["source"] == "claude" else codex_answer(o, st, name, t)
                        except (ValueError, AttributeError, TypeError):
                            continue
                        if a and t >= closed:
                            self._add(lid, t, a)
                    else:
                        continue
                    break                           # half a line: stop here, the rest may be written while we read
            self.db.execute("update log set k = ?, off = ?, state = ? where id = ?", (key, off, json.dumps(st), lid))
        self.seen[f["path"]] = (f["size"], key)

    def _done(self, now: float):
        if not self.ready():
            return
        missed, self.missed = self.missed, False
        with self.lock:
            with self.db:
                last, today = self.info("last"), time.strftime("%Y-%m-%d", time.localtime(now))
                if last and now - last > GAP:
                    self.info("gaps", (self.info("gaps") or []) + [[time.strftime("%Y-%m-%d", time.localtime(x)) for x in (last, now - GAP)]])
                self.info("last", now)
                since = self.info("since") or {}
                if len(since) < 2:
                    # one old log that is still there does not prove that the others were not deleted
                    for source, day in self._first():
                        if source not in since:
                            since[source] = max(day, time.strftime("%Y-%m-%d", time.localtime(now - CLAUDE_KEEPS + 86400))) if source == "claude" else day
                    self.info("since", since)
                if self.info("day") == today:
                    return
                if not missed:
                    self.info("closed", now - RAW_DAYS * 86400)
                    self.db.execute("delete from answer where t < ?", (now - RAW_DAYS * 86400,))
            tmp = self.copy + ".tmp"
            if os.path.exists(tmp):
                os.remove(tmp)
            out = sqlite3.connect(tmp)
            try:
                self.db.backup(out)
                sound = out.execute("pragma integrity_check").fetchone()[0] == "ok"
            finally:
                out.close()
            if not sound:                           # never replace a good copy by a damaged one
                raise sqlite3.DatabaseError("damaged")
            os.replace(tmp, self.copy)
            with self.db:
                self.info("day", today)             # only now: a copy that failed is tried again next round

    def rows(self, first: dt.date, last: dt.date) -> list[dict]:
        """Per day, log and model; everything in the period, also projects that were not picked (needed to divide fixed costs)."""
        with self.lock:
            if not self.db:
                return []
            rs = self.db.execute("select day.day, log.name, log.k, log.source, model.name, fast, size, n, input, output, read, write5, write60 from day "
                                 "join log on log.id = day.log join model on model.id = day.model where day.day between ? and ?", (first.isoformat(), last.isoformat())).fetchall()
        names = ("day", "log", "k", "source", "model", "fast", "size", "n", *COUNTS)
        return [dict(zip(names, r)) for r in rs]

    def _first(self) -> list:
        return self.db.execute("select source, min(day) from day join log on log.id = day.log group by source").fetchall()

    def status(self) -> dict:
        with self.lock:
            if not self.db:
                return {}
            return {"since": self.info("since") or {}, "first": min((d for _, d in self._first()), default=None), "last": self.info("last"), "gaps": self.info("gaps") or []}
