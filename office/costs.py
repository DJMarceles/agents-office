"""Costs and margin, for your own eyes only, plus the diary that is written every day per project.

Two amounts side by side, always without VAT:
  API value       the tokens times the official price of that day;
  actually paid   what you fill in yourself for subscriptions and API costs, divided over ALL your projects by API value.
An amount per month stays valid until you fill in another one; zero is allowed too. None of this belongs in a client document.
"""
from __future__ import annotations

import csv
import datetime as dt
import os
import sqlite3
import threading
import time

from .i18n import decimal_comma
from .i18n import t as t_
from .prices import CHECKED, Prices, clean_settings, model_name
from .usage import COUNTS

SOURCES = ("claude", "codex")


def _month_end(month: str) -> dt.date:
    y, m = int(month[:4]), int(month[5:])
    return dt.date(y + m // 12, m % 12 + 1, 1) - dt.timedelta(1)


def _dec(x: float) -> str:
    return f"{x:.2f}".replace(".", ",") if decimal_comma() else f"{x:.2f}"


def _text(s) -> str:
    s = str(s)
    if s[:1] in ("=", "+", "-", "@", "\t", "\r"):
        s = "'" + s
    return '"' + s.replace('"', '""') + '"' if any(c in s for c in '",;\n\r') else s


def _content(raw: bytes) -> dict:
    """Per line of a diary file (date and project, or date, project and model) what is in every column: the tokens, or 1 if something is filled in."""
    text, out = raw.decode("utf-8-sig", "replace"), {}
    for r in list(csv.reader(text.splitlines(), delimiter=";" if ";" in text.split("\n")[0] else ","))[1:]:
        tokens = range(len(r) - 5, len(r) - 1)          # the last column is a value that follows the prices: that one may change
        cells = [int(c) if n in tokens and c.isdecimal() else int(bool(c.strip("0.,"))) for n, c in enumerate(r[:-1])]
        key = tuple(r[:2] if len(r) == 11 else r[:3])
        out[key] = [a + b for a, b in zip(cells, out.get(key, [0] * len(cells)))]
    return out


def _loses(old: bytes, new: bytes) -> bool:
    """Would something disappear from the diary by writing the new text?"""
    try:
        after = _content(new)
        return any(k not in after or any(a < b for a, b in zip(after[k], v)) for k, v in _content(old).items())
    except (csv.Error, ValueError):
        return True


class CostDesk:
    def __init__(self, folder, book, usage, project_id, project_name, load, save, currency="EUR", helper=lambda k: None):
        self.helper = helper          # folder -> name of a helper program (costs tokens, but gets no agent hours on purpose), or None
        self.folder, self.book, self.usage, self.currency = folder, book, usage, currency
        self.project_id, self.project_name, self._save = project_id, project_name, save
        self.path = os.path.join(folder, "own-prices.json") if folder else ""
        self.lock = threading.Lock()
        self.broken = self.other_currency = False
        self.own = {"prices": [], "months": {}}
        if self.path and os.path.exists(self.path):
            data = load(self.path)
            own = clean_settings(data)
            if own is None:
                os.replace(self.path, f"{self.path}.broken-{int(time.time())}")   # keep it, do not overwrite
                self.broken = True
            elif data.get("currency", currency) != currency:
                # amounts and rates in another currency would be silently wrong; token prices are in dollars and stay
                os.replace(self.path, f"{self.path[:-5]}-kept-{int(time.time())}.json")
                self.own, self.other_currency = {"prices": own["prices"], "months": {}}, True
                save(self.path, {**self.own, "currency": currency})
            else:
                self.own = own
        self._written: dict = {}      # month -> when the diary was last checked
        self._round = 0               # goes up with every new price

    # ---- what you fill in yourself
    def settings(self) -> dict:
        with self.lock:
            p = Prices(self.own, self.currency)
            return {"prices": p.listing(), "rates": p.rates, "own": self.own, "broken": self.broken, "other_currency": self.other_currency, "checked": CHECKED}

    def save_settings(self, data) -> bool:
        own = clean_settings(data)
        if own is None or not self.path:
            return False
        with self.lock:
            self._save(self.path, {**own, "currency": self.currency})
            self.own, self.broken, self.other_currency = own, False, False
            self._written = {}
            self._round += 1
        return True

    def paid(self, month: str, source: str) -> float | None:
        known = [m for m, v in self.own["months"].items() if m <= month and v.get(source) is not None]
        return self.own["months"][max(known)][source] if known else None

    # ---- arithmetic
    def _valued(self, first: dt.date, last: dt.date) -> list[dict]:
        prices, out = Prices(self.own, self.currency), []
        for r in self.usage.rows(first, last):
            usd, unsure = prices.dollars(r)
            rate, real = prices.rate(r["day"][:7])
            out.append({**r, "model": model_name(r["model"]), "pid": self.project_id(r["k"]) if r["k"] else "", "tokens": sum(r[c] for c in COUNTS),
                        "usd": usd, "api": None if usd is None or rate is None else usd * rate, "fast_unknown": unsure, "rate_guessed": not real, "no_rate": rate is None})
        return out

    def _share(self, rows: list[dict]):
        """Adds each line's share of the amount paid. Rows must contain whole months, of all projects."""
        groups: dict = {}
        for r in rows:
            groups.setdefault((r["day"][:7], r["source"]), []).append(r)
        for (month, source), rs in groups.items():
            amount = self.paid(month, source)
            known = [r for r in rs if r["usd"] is not None and r["tokens"]]
            each = (sum(r["usd"] for r in known) / sum(r["tokens"] for r in known) if known else 0) or 1   # without a price the average per token counts
            weigh = [r["tokens"] * each if r["usd"] is None else r["usd"] for r in rs]
            if not sum(weigh):                      # everything free: divide by tokens, so that the amount does not vanish
                weigh = [r["tokens"] for r in rs] if any(r["tokens"] for r in rs) else [1] * len(rs)
            total = sum(weigh)
            for r, w in zip(rs, weigh):
                r["paid"] = None if amount is None else amount * w / total

    def _undivided(self, rows: list[dict], month: str, last: str) -> list:
        """Months you paid for without any recorded usage: that money is in no project, so it has to be mentioned."""
        used, out = {(r["day"][:7], r["source"]) for r in rows}, []
        while month <= last:
            out += [[month, s, self.paid(month, s)] for s in SOURCES if self.paid(month, s) and (month, s) not in used]
            month = (_month_end(month) + dt.timedelta(1)).isoformat()[:7]
        return out

    def _no_hours(self, key: str) -> tuple[str, str]:
        """Kind and name of usage without measured hours. Hours are never made up here."""
        name = self.helper(key)
        return ("helper", name) if name else ("untimed", self.project_name(key) if key else t_("unknown project"))

    def report(self, first: dt.date, last: dt.date, picked: set[str]) -> dict:
        a, b = first.isoformat(), last.isoformat()
        with self.lock:
            try:
                rows, status = self._valued(first.replace(day=1), _month_end(b[:7])), self.usage.status()
            except sqlite3.Error:
                rows, status = [], {}
            closed = not status                     # the usage book cannot be read right now: that is not the same as no usage
            self._share(rows)
            undivided = [] if closed else self._undivided(rows, a[:7], min(b[:7], time.strftime("%Y-%m")))
        rows = [r for r in rows if a <= r["day"] <= b]
        hours = self.book.report(first, last, picked, self.project_id, self.project_name)
        chosen = [r for r in rows if r["pid"] in picked]
        minutes = {(r["id"], r["day"]): r["minutes"] for r in hours["rows"]}
        answers: dict = {}
        for r in chosen:
            answers[r["pid"], r["day"]] = answers.get((r["pid"], r["day"]), 0) + r["n"]
        untracked: dict = {}          # minutes on days without any token count: their costs are unknown, not zero
        for (pid, d), m in minutes.items():
            if (pid, d) not in answers:
                untracked[pid] = untracked.get(pid, 0) + m
        models: dict = {}

        def add(group: str, r: dict, spent: float):
            m = models.setdefault(group, {}).setdefault(r["model"], {"model": r["model"], "source": r["source"], "minutes": 0.0, "n": 0, "in": 0, "out": 0, "read": 0, "write": 0,
                                                                       "unknown": 0, "api": 0.0, "paid": 0.0})
            m["minutes"] += spent
            for k, v in (("n", r["n"]), ("in", r["input"]), ("out", r["output"]), ("read", r["read"]), ("write", r["write5"] + r["write60"]), ("paid", r["paid"] or 0)):
                m[k] += v
            if r["api"] is None:
                m["unknown"] += r["tokens"]
            else:
                m["api"] += r["api"]
        for r in chosen:
            # hours per model are an estimate: the hours of that day, divided by the number of answers
            add(r["pid"], r, minutes.get((r["pid"], r["day"]), 0) * r["n"] / answers[r["pid"], r["day"]])
        # everything that is not ticked shares in what you pay as well; otherwise part of the amount seems to have vanished
        timed, rest = {p["id"] for p in hours["projects"]}, {}
        if timed - picked:            # also without any tokens: their revenue is missing, so the profit over everything is unknown
            rest["other|"] = {"kind": "other", "name": "", "ids": timed - picked, "unpaid": False}
        for r in rows:
            if r["pid"] in picked:
                continue
            kind, name = ("other", "") if r["pid"] in timed else self._no_hours(r["k"])
            g = rest.setdefault(f"{kind}|{name}", {"kind": kind, "name": name, "ids": set(), "unpaid": False})
            g["ids"].add(r["pid"])
            g["unpaid"] |= r["paid"] is None
            add(f"{kind}|{name}", r, 0)
        shown = {p["id"]: p for p in hours["projects"] if p["id"] in picked}
        for r in chosen:
            shown.setdefault(r["pid"], {"id": r["pid"], "name": self.project_name(r["k"]), "minutes": 0, "own": 0})   # tokens, but not a full minute yet
        return {"from": a, "to": b, "closed": closed, "since": status.get("since", {}), "gaps": [g for g in status.get("gaps", []) if g[0] <= b and g[1] >= a],
                "projects": [{**{k: p[k] for k in ("id", "name", "minutes", "own")}, "untracked": untracked.get(p["id"], 0), "models": sorted(models.get(p["id"], {}).values(), key=lambda m: -(m["api"] + m["paid"]))}
                             for p in shown.values()],
                "rest": [{"kind": g["kind"], "name": g["name"], "count": len(g["ids"]), "unpaid": g["unpaid"], "models": list(models.get(k, {}).values())}
                         for k, g in sorted(rest.items(), key=lambda x: (("other", "helper", "untimed").index(x[1]["kind"]), x[0]))],
                "undivided": undivided, "unpaid": sorted({(r["day"][:7], r["source"]) for r in chosen if r["paid"] is None}),
                "fast_unknown": sorted({r["model"] for r in chosen if r["fast_unknown"]}), "rate_guessed": sorted({r["day"][:7] for r in chosen if r["rate_guessed"]}),
                "no_rate": any(r["no_rate"] for r in chosen), "running": b[:7] >= time.strftime("%Y-%m"),
                "old_prices": b > (dt.date.fromisoformat(CHECKED) + dt.timedelta(60)).isoformat()}

    # ---- diary
    def diary(self, now: float):
        """Two files per month that a spreadsheet opens as is: per day and project, and the same per model. The books remain the source."""
        if not self.folder or not self.usage.ready():     # without the usage book the token columns would be wiped
            return
        days = [time.strftime("%Y-%m", time.localtime(e["iv"][0][0] / 1000)) for e in list(self.book.logs.values()) if e["iv"]]
        begun = self.usage.status().get("first")
        days += [begun[:7]] if begun else []
        this = time.strftime("%Y-%m", time.localtime(now))
        before = (dt.date.fromisoformat(this + "-01") - dt.timedelta(1)).isoformat()[:7]
        month = min(days, default=this)
        while month <= this:
            # this month and the previous one every ten minutes, older months only after a start or a new price
            with self.lock:
                at, current = self._written.get(month), self._round
            if at is None or month in (this, before) and now - at >= 600:
                self._write(month)
                with self.lock:
                    if current == self._round:      # otherwise a new price came in while writing: do it again next time
                        self._written[month] = now
            month = (_month_end(month) + dt.timedelta(1)).isoformat()[:7]

    def _write(self, month: str):
        first, last = dt.date.fromisoformat(month + "-01"), _month_end(month)
        everyone = {self.project_id(e["k"]) for e in list(self.book.logs.values())}
        hours = self.book.report(first, last, everyone, self.project_id, self.project_name)
        with self.lock:
            rows = self._valued(first, last)
        names = {p["id"]: p["name"] for p in hours["projects"]}
        for r in rows:
            if r["pid"] not in names:
                kind, name = self._no_hours(r["k"])
                names[r["pid"]] = t_("{name} (helper program)", name=name) if kind == "helper" else name
        day: dict = {(r["day"], r["id"]): {"min": r["minutes"], "own": r["own"], "rows": []} for r in hours["rows"]}
        for r in rows:
            day.setdefault((r["day"], r["pid"]), {"min": 0, "own": 0, "rows": []})["rows"].append(r)

        def tokens(rs):
            return [sum(r["input"] for r in rs), sum(r["output"] for r in rs), sum(r["read"] for r in rs), sum(r["write5"] + r["write60"] for r in rs)]

        def value(rs):
            return "" if not rs else t_("unknown") if any(r["api"] is None for r in rs) else _dec(sum(r["api"] for r in rs))
        heads = [t_("Input tokens"), t_("Output tokens"), t_("Cache read"), t_("Cache write"), t_("API value in {cur}", cur=self.currency)]
        a = [[t_("Date"), t_("Project"), t_("Agent minutes"), t_("Agent hours"), t_("Guidance minutes"), t_("Models"), *heads]]
        b = [[t_("Date"), t_("Project"), t_("Model"), t_("Answers"), *heads]]
        for (d, pid), v in sorted(day.items(), key=lambda x: (x[0][0], names.get(x[0][1], "").lower(), x[0][1])):
            rs, name = v["rows"], _text(names[pid])
            a.append([d, name, v["min"], _dec(v["min"] / 60), v["own"], _text(", ".join(sorted({r["model"] for r in rs}))), *(tokens(rs) if rs else [""] * 4), value(rs)])
            for m in sorted({r["model"] for r in rs}):
                part = [r for r in rs if r["model"] == m]
                b.append([d, name, _text(m), sum(r["n"] for r in part), *tokens(part), value(part)])
        for kind, lines in (("diary", a), ("models", b)):
            self._csv(os.path.join(self.folder, "diary", f"{kind}-{month}.csv"), lines)

    @staticmethod
    def _csv(path: str, lines: list):
        text = ("\ufeff" + "".join((";" if decimal_comma() else ",").join(map(str, r)) + "\r\n" for r in lines)).encode()
        if os.path.exists(path):
            with open(path, "rb") as fh:
                old = fh.read()
            if old == text:
                return
            if _loses(old, text):
                os.replace(path, f"{path[:-4]}-kept-{int(time.time())}.csv")   # something would disappear: the old one stays next to it
        elif len(lines) == 1:
            return
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + ".tmp", "wb") as fh:
            fh.write(text)
        os.replace(path + ".tmp", path)
