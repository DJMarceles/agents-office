"""Interface language. English text is the key; web/locales/<lang>.json holds the translations, shared with the browser."""
from __future__ import annotations

import json
import os
import re

LOCALES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "locales")
_messages: dict = {}
_lang = "en"


def available() -> list[str]:
    try:
        return ["en", *sorted(n[:-5] for n in os.listdir(LOCALES) if n.endswith(".json"))]
    except OSError:
        return ["en"]


def set_language(lang: str | None) -> str:
    """Unknown or missing languages fall back to English."""
    global _messages, _lang
    lang = str(lang or "en").lower().split("-")[0]
    _messages, _lang = {}, "en"
    if lang != "en" and re.fullmatch(r"[a-z]{2,3}", lang):
        try:
            with open(os.path.join(LOCALES, lang + ".json"), encoding="utf-8") as fh:
                _messages, _lang = json.load(fh), lang
        except (OSError, ValueError):
            pass
    return _lang


def language() -> str:
    return _lang


def decimal_comma() -> bool:
    """Numbers and separators in files follow the language, the way a spreadsheet expects them."""
    return _lang not in ("en", "he", "hi", "ja", "ko", "th", "zh")


def messages() -> dict:
    return _messages


def t(text: str, **values) -> str:
    text = _messages.get(text) or text
    return re.sub(r"\{(\w+)\}", lambda m: str(values.get(m[1], m[0])), text) if values else text
