"""Token prices with their start date, exchange rates, and what you fill in yourself. Dollars per million tokens.

Sources, checked on the date in CHECKED:
  Anthropic: platform.claude.com/docs/en/about-claude/pricing and /docs/en/release-notes/overview
  OpenAI:    developers.openai.com/api/docs/pricing, /changelog and the page per model
  Rate:      monthly average of the ECB through xrates.eu; December 2026 runs up to and including the 22nd
A day of usage gets the price that applied on that day. If a model or date is not listed, the price is unknown and never zero.
"""
from __future__ import annotations

import datetime as dt
import re

CHECKED = "2026-12-23"
FIELDS = ("input", "output", "read", "write5", "write60")
# model -> [(start date, input, output, cache read, cache write short, cache write long)]
PRICES = {
    "claude-fable-5-2": [("2026-11-09", 8, 40, .20, 10, 16)],
    "claude-mythos-5-2": [("2026-11-09", 8, 40, .20, 10, 16)],
    "claude-opus-5-6": [("2026-12-21", 4, 20, .20, 5, 8)],
    "claude-sonnet-5-6": [("2026-12-21", 2, 10, .10, 2.5, 4)],
    "claude-haiku-5-5": [("2026-10-07", .10, .50, .01, .125, .20)],
    "claude-sonnet-5-5": [("2026-09-28", 2, 10, .20, 2.5, 4), ("2026-10-07", 2, 10, .10, 2.5, 4)],
    "claude-opus-5-5": [("2026-09-22", 4, 20, .20, 5, 8)],
    "claude-fable-5-1": [("2026-09-01", 10, 50, .25, 12.5, 20)],
    "claude-mythos-5-1": [("2026-09-01", 10, 50, .25, 12.5, 20)],
    "claude-opus-5": [("2026-07-24", 5, 25, .50, 6.25, 10)],
    "claude-sonnet-5": [("2026-06-30", 2, 10, .20, 2.5, 4)],
    "claude-fable-5": [("2026-06-09", 10, 50, 1, 12.5, 20)],
    "claude-mythos-5": [("2026-06-09", 10, 50, 1, 12.5, 20)],
    "claude-opus-4-8": [("2026-05-28", 5, 25, .50, 6.25, 10)],
    "claude-opus-4-7": [("2026-04-16", 5, 25, .50, 6.25, 10)],
    "claude-sonnet-4-6": [("2026-02-17", 3, 15, .30, 3.75, 6)],
    "claude-opus-4-6": [("2026-02-05", 5, 25, .50, 6.25, 10)],
    "claude-opus-4-5": [("2025-11-24", 5, 25, .50, 6.25, 10)],
    "claude-haiku-4-5": [("2025-10-15", 1, 5, .10, 1.25, 2)],
    "claude-sonnet-4-5": [("2025-09-29", 3, 15, .30, 3.75, 6)],
    "gpt-6.3-astra": [("2026-12-11", 8, 40, .40, 10, 20)],
    "gpt-6.2-astra": [("2026-11-17", 8, 40, .40, 10, 20)],
    "gpt-6.2-sol": [("2026-11-17", 2, 10, .10, 2.5, 5)],
    "gpt-6.1-terra": [("2026-10-26", 1, 5, .05, 1.25, 2.5)],
    "gpt-6.1-sol": [("2026-09-29", 2, 10, .10, 2.5, 5)],
    "gpt-6-sol": [("2026-09-22", 2, 10, .20, 2.5, 5)],
    "gpt-6-luna": [("2026-09-22", .10, .50, .01, .125, .25)],
    "gpt-6-astra": [("2026-09-03", 10, 50, 1, 12.5, 25)],
    # GPT-5.6 Sol: promotional price from 21 August, "at least until 21 November 2026"; now it says 5 / 30 again.
    # The cache price during the promotion (0.40) follows from the fixed tenth of the input price.
    "gpt-5.6-sol": [("2026-07-09", 5, 30, .50, 6.25, 12.5), ("2026-08-21", 4, 20, .40, 5, 10), ("2026-11-22", 5, 30, .50, 6.25, 12.5)],
    "gpt-5.6-terra": [("2026-07-09", 2.5, 15, .25, 3.125, 6.25), ("2026-07-30", 2, 12, .20, 2.5, 5)],
    # Older than GPT-5.6: taken from the price list of LiteLLM (github.com/BerriAI/litellm), not checked with OpenAI itself.
    # Cache writes had no price of their own then and count as ordinary input.
    "gpt-5.5": [("2026-04-24", 5, 30, .50, 5, 5)],
    "gpt-5.4": [("2026-03-05", 2.5, 15, .25, 2.5, 2.5)],
    "gpt-5.4-mini": [("2026-03-17", .75, 4.5, .075, .75, .75)],
    "gpt-5.3-codex": [("2026-02-24", 1.75, 14, .175, 1.75, 1.75)],
    "gpt-5.6-luna": [("2026-07-09", 1, 6, .10, 1.25, 2.5), ("2026-07-30", .20, 1.20, .02, .25, .50)],
}
ALIAS = {"gpt-5.6": "gpt-5.6-sol"}
# large prompts: from which class (see usage.size_class) and times how much for input, cache and output
LONG = {"claude-haiku-5-5": (1, 5, 5, 5), "gpt-6": (2, 2, 2, 1.5), "gpt-5.6": (2, 2, 2, 1.5),
        "gpt-5.5": (2, 2, 2, 1.5), "gpt-5.4": (2, 2, 2, 1.5)}
# fast mode and ultrafast mode, times the ordinary rate; only what the provider mentions
FAST = {"claude-fable-5-2": (2,), "claude-mythos-5-2": (2,), "claude-opus-5-6": (2,), "claude-opus-5-5": (2,), "claude-opus-5": (2,), "claude-opus-4-8": (2,),
        "gpt-6.2-astra": (2, 3), "gpt-6.2-sol": (2, 3), "gpt-6.1-sol": (2, 6), "gpt-6": (2,), "gpt-5.6-sol": (2,), "gpt-5.5": (2.5,), "gpt-5.4": (2,), "gpt-5.4-mini": (2,), "gpt-5.3-codex": (2,)}
# euro per dollar, average per month
EURO = {"2026-01": .8520, "2026-02": .8458, "2026-03": .8652, "2026-04": .8543, "2026-05": .8567, "2026-06": .8683, "2026-07": .8759,
         "2026-08": .8626, "2026-09": .8686, "2026-10": .8927, "2026-11": .9040, "2026-12": .9267}
MODEL = re.compile(r"[a-z0-9][a-z0-9._:@-]{0,79}")


def model_name(raw: str) -> str:
    """Without date and additions: claude-haiku-4-5-20251001 and claude-opus-5-5[1m] become the name from the price list."""
    s = raw.lower().split("/")[-1]
    s = re.sub(r"-(?:20\d{6}|20\d\d-\d\d-\d\d)$", "", re.sub(r"\[.*\]$", "", s))
    return ALIAS.get(s, s)


def _family(table: dict, model: str):
    for key in sorted(table, key=len, reverse=True):
        if model == key or key in ("gpt-6", "gpt-5.6") and model.startswith(key):
            return table[key]
    return None


class Prices:
    """What you fill in yourself (own) goes before the supplied list and is never touched by an update."""

    def __init__(self, own: dict, currency: str = "EUR"):
        self.fixed = currency == "USD"       # prices are in dollars, so there is nothing to convert
        self.rates = {} if self.fixed else {**(EURO if currency == "EUR" else {}), **{m: v["rate"] for m, v in (own.get("months") or {}).items() if v.get("rate")}}
        self.table = {m: {r[0]: r[1:] for r in rs} for m, rs in PRICES.items()}
        self.mine: dict = {}
        for p in own.get("prices") or []:
            self.mine.setdefault(model_name(p["model"]), {})[p["since"]] = tuple(p[f] for f in FIELDS)

    def at(self, model: str, day: str):
        """Your own price counts from its start date, also when the supplied list gets a newer one."""
        for table in (self.mine, self.table):
            begun = [d for d in table.get(model, ()) if d <= day]
            if begun:
                return table[model][max(begun)]
        return None

    def rate(self, month: str) -> tuple[float | None, bool]:
        """Your currency per dollar, and whether it really is the rate of that month; otherwise the nearest known month. None = no rate known at all."""
        if self.fixed:
            return 1.0, True
        if month in self.rates or not self.rates:
            return self.rates.get(month), True
        before = [m for m in self.rates if m < month]
        return self.rates[max(before) if before else min(self.rates)], False

    def dollars(self, row: dict) -> tuple[float | None, bool]:
        """Value of these tokens in dollars (None = price unknown), and whether a fast mode without a known rate was part of it."""
        m = model_name(row["model"])
        p = self.at(m, row["day"])
        if p is None:
            return None, False
        inp, cache, out = 1, 1, 1
        big = _family(LONG, m)
        if big and row["size"] >= big[0]:
            inp, cache, out = big[1:]
        times, unsure = 1, False
        if row["fast"]:
            fast = _family(FAST, m) or ()
            if len(fast) >= row["fast"]:
                times = 6 if row["fast"] == 2 and m.startswith("gpt-6.2") and row["day"] >= "2027-03-01" else fast[row["fast"] - 1]
            else:
                unsure = True
        total = row["input"] * p[0] * inp + row["output"] * p[1] * out + (row["read"] * p[2] + row["write5"] * p[3] + row["write60"] * p[4]) * cache
        return total * times / 1e6, unsure

    def listing(self) -> list[dict]:
        rows = [{"model": m, "since": d, **dict(zip(FIELDS, p)), "own": own} for own, table in ((True, self.mine), (False, self.table)) for m, ps in table.items() for d, p in ps.items()]
        return sorted(sorted(rows, key=lambda r: (r["own"], r["since"]), reverse=True), key=lambda r: r["model"])


def _number(v, top: float) -> bool:
    return type(v) in (int, float) and 0 <= v <= top


def clean_settings(d) -> dict | None:
    """Checks what the page sends; None if anything is wrong, so that half nonsense is never saved."""
    try:
        out: dict = {"prices": [], "months": {}}
        for p in d["prices"]:
            if dt.date.fromisoformat(p["since"]).isoformat() != p["since"] or not MODEL.fullmatch(p["model"]) or not all(_number(p[f], 10000) for f in FIELDS):
                return None
            out["prices"].append({"model": model_name(p["model"]), **{k: p[k] for k in ("since", *FIELDS)}})
        for m, v in d["months"].items():
            if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", m):
                return None
            row = {k: v[k] for k in ("rate", "claude", "codex") if v.get(k) is not None}
            if not all(_number(x, 100000 if k == "rate" else 1e9) for k, x in row.items()) or row.get("rate") == 0:
                return None
            if row:
                out["months"][m] = row
        return out if len(out["prices"]) <= 300 and len(out["months"]) <= 240 else None
    except (KeyError, TypeError, ValueError, AttributeError):
        return None
