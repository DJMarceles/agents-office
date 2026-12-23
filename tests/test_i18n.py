"""Every text on screen has a translation, and the translation keeps the same blanks."""
import glob
import html
import json
import os
import re

import pytest

from conftest import ROOT

LIT = r'"((?:[^"\\]|\\.)*)"'
CALL = re.compile(r"(?<![\w.$])(?:tt?|t_|T|i18n\.t)\(")
PLURAL = re.compile(r"(?<![\w.$])tn\((?:.{0,60}?),\s*" + LIT + r",\s*" + LIT)


TILE = re.compile(r'\btile\((?:[^"`\n]|"–")*?, ' + LIT)          # these two hand their text to t() later on
DOING = re.compile(r"const DOING = \{(.*?)\};", re.S)


def first_argument(s, i):
    depth, quote, start = 0, None, i
    while i < len(s):
        c = s[i]
        if quote:
            if c == "\\":
                i += 1
            elif c == quote:
                quote = None
        elif c in "\"'`":
            quote = c
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            if not depth:
                break
            depth -= 1
        elif c == "," and not depth:
            break
        i += 1
    return s[start:i]


def texts():
    keys = {}
    for path in glob.glob(ROOT + "/web/*.js") + glob.glob(ROOT + "/web/js/*.js") + glob.glob(ROOT + "/office/*.py") + [ROOT + "/server.py", ROOT + "/widget/Agents Office.js"]:
        with open(path, encoding="utf-8") as fh:
            s = fh.read()
        found = []
        for m in CALL.finditer(s):
            found += re.findall(LIT, re.sub(r'(?:===?|!==?)\s*"[^"]*"', "", first_argument(s, m.end())))
        for m in PLURAL.finditer(s):
            found += m.groups()
        found += TILE.findall(s) + [k for m in DOING.finditer(s) if path.endswith("list.js") for k in re.findall(LIT, m[1])]
        keys.update((json.loads(f'"{k}"'), os.path.basename(path)) for k in found)
    for path in glob.glob(ROOT + "/web/*.html"):
        with open(path, encoding="utf-8") as fh:
            s = re.sub(r"<script\b.*?</script\b[^>]*>|<!--.*?--!?>", "", fh.read(), flags=re.S | re.I)
        for k in re.findall(r">([^<]+)<", s) + re.findall(r'(?:title|aria-label|placeholder)="([^"]+)"', s):
            k = html.unescape(k).strip()
            if re.search("[A-Za-z]{2}", k):
                keys[k] = os.path.basename(path)
    return keys


@pytest.mark.parametrize("path", glob.glob(ROOT + "/web/locales/*.json"))
def test_translation_is_complete(path):
    with open(path, encoding="utf-8") as fh:
        messages = json.load(fh)
    keys = texts()
    assert len(keys) > 200
    not_text = re.compile(r"Agents Office|[-\d]*|[a-z]+(_[a-z]+)+")   # the name, numbers and field names
    assert {k: f for k, f in keys.items() if k not in messages and not not_text.fullmatch(k)} == {}
    blanks = lambda s: sorted(set(re.findall(r"\{\w+\}", s)))  # noqa: E731
    assert [k for k, v in messages.items() if blanks(k) != blanks(v)] == []
