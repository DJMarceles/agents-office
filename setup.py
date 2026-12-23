#!/usr/bin/env python3
"""Asks for your own settings and keeps them in office.local.json (never in git). Run it again to change them.

Without questions, for scripts and AI agents:
    python3 setup.py --yes company="Example Studio" language=en currency=EUR project_dirs="~/Projects, ~/Work"
"""
from __future__ import annotations

import json
import os
import re
import sys

from office import i18n
from office.config import DEFAULTS, ROOT, _expand, _read

TARGET = os.environ.get("OFFICE_LOCAL") or os.path.join(ROOT, "office.local.json")


def _one(text: str) -> str:
    text = text.strip()
    if not text or len(text) > 60:
        raise ValueError("use 1 to 60 characters")
    return text


def _language(text: str) -> str:
    text = text.strip().lower()
    if text not in i18n.available():
        raise ValueError("choose from: " + ", ".join(i18n.available()))
    return text


def _match(pattern: str, hint: str, change=str.strip):
    def check(text: str) -> str:
        text = change(text.strip())
        if not re.fullmatch(pattern, text):
            raise ValueError(hint)
        return text
    return check


def _timezone(text: str) -> str:
    text = text.strip()
    if text:
        try:
            from zoneinfo import ZoneInfo
            ZoneInfo(text)
        except Exception:  # noqa: BLE001 - unknown name, or no time zone list on this system
            raise ValueError("unknown time zone; write it like Europe/Amsterdam, or leave it empty")
    return text


def _percent(text: str) -> float:
    try:
        n = float(text.strip().rstrip("%").replace(",", "."))
    except ValueError:
        raise ValueError("use a number, such as 21")
    if not 0 <= n <= 100:
        raise ValueError("use a number from 0 to 100")
    return int(n) if n == int(n) else n


def _folders(text: str) -> list[str]:
    dirs = [p.strip() for p in text.split(",") if p.strip()]
    for p in dirs:
        if not os.path.isdir(_expand(p)):
            print(f"  note: {p} does not exist (yet)")
    return dirs


def _logo(text: str) -> str:
    text = text.strip()
    if text and (not os.path.isfile(_expand(text)) or not text.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".svg"))):
        raise ValueError("no PNG, JPG, WebP or SVG found there")
    return text


def _categories(text: str) -> dict:
    """'Clients: acme, globex; Internal: tools' -> {"Clients": ["acme", "globex"], "Internal": ["tools"]}"""
    out = {}
    for part in filter(None, (p.strip() for p in text.split(";"))):
        name, sep, words = part.partition(":")
        words = [w.strip().lower() for w in words.split(",") if w.strip()]
        if not sep or not name.strip() or not words:
            raise ValueError("write it like  Clients: acme, globex; Internal: tools")
        out[name.strip()] = words
    return out


def _yes(text: str) -> bool:
    text = text.strip().lower()
    if text not in ("y", "yes", "true", "n", "no", "false", ""):
        raise ValueError("answer yes or no")
    return text[:1] in ("y", "t")


QUESTIONS = [
    ("company", "Name on the building and on the hours overview", _one),
    ("language", "Language (en or nl)", _language),
    ("accent", "Brand colour", _match(r"#[0-9a-fA-F]{6}", "write it like #0D9488")),
    ("logo_file", "Logo file, optional (PNG, JPG, WebP or SVG)", _logo),
    ("timezone", "Time zone, empty = the one of your browser", _timezone),
    ("currency", "Currency for the hours overview", _match(r"[A-Z]{3}", "use three letters, such as EUR", str.upper)),
    ("vat_percent", "VAT or sales tax in percent, 0 = none", _percent),
    ("project_dirs", "Folders with your projects, separated by commas", _folders),
    ("categories", "Categories by words in the project name, optional\n  like  Clients: acme, globex; Internal: tools", _categories),
    ("iphone_widget", "Widget on your iPhone, needs a Mac with iCloud Drive and the free Scriptable app (yes or no)", _yes),
]


def shown(value) -> str:
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, dict):
        return "; ".join(f"{k}: {', '.join(v)}" for k, v in value.items())
    return ", ".join(value) if isinstance(value, list) else str(value)


def save(values: dict):
    tmp = TARGET + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as fh:
        json.dump(values, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    os.replace(tmp, TARGET)


def main(argv: list[str]) -> int:
    mine = _read(TARGET)
    current = {**DEFAULTS, **_read(os.path.join(ROOT, "office.config.json")), **mine}
    checks = {k: check for k, _q, check in QUESTIONS}
    if argv[:1] == ["--yes"]:
        for arg in argv[1:]:
            key, sep, text = arg.partition("=")
            if not sep or key not in checks:
                print(f"Unknown setting: {arg}\nChoose from: {', '.join(checks)}", file=sys.stderr)
                return 2
            try:
                mine[key] = checks[key](text)
            except ValueError as exc:
                print(f"{key}: {exc}", file=sys.stderr)
                return 2
    elif argv:
        print(__doc__)
        return 0 if argv[0] in ("-h", "--help") else 2
    else:
        print("Agents Office: your settings. Press Enter to keep what is between [ ]. Type - to make it empty.\n")
        for key, question, check in QUESTIONS:
            while True:
                try:
                    text = input(f"{question} [{shown(current[key])}]: ").strip()
                except (EOFError, KeyboardInterrupt):
                    print("\nStopped. Nothing was saved.")
                    return 1
                if not text:
                    break
                try:
                    mine[key] = check("" if text == "-" else text)
                    break
                except ValueError as exc:
                    print(f"  {exc}")
    save(mine)
    print(f"\nSaved in {os.path.basename(TARGET)}. This file stays on your computer and is not part of git.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
