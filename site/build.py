#!/usr/bin/env python3
"""Build the website: landing page plus the online demo, as plain files without a server.

    python3 site/build.py [--data folder] [--seconds 180] [--out site/dist]

The demo is the office from web/, unchanged apart from the few lines in PATCHES, with site/src/demo-api.js answering from a recording
of the sample projects. A patch that no longer fits stops the build, so an update of the office can never publish a half-working demo.
"""
import argparse
import base64
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SITE = Path(__file__).resolve().parent
ROOT = SITE.parent
SMALL = 'document.documentElement.classList.contains("small")'
PATCHES = {   # file: [(old, new, how often)]
    "app.js": [
        ("Math.min(2, window.devicePixelRatio || 1)", f"Math.min({SMALL} ? 1.5 : 2, window.devicePixelRatio || 1)", 2),
        ("sun.shadow.mapSize.set(2048, 2048);", f"{SMALL} ? sun.shadow.mapSize.set(1024, 1024) : sun.shadow.mapSize.set(2048, 2048);", 1),
("const s = fullShot(floorTargets()), pad = viewPad();", f"const s = fullShot(floorTargets()), pad = viewPad(); if ({SMALL}) {{ s.p.x = 3; s.w = 52; }}", 1),
        ("const viewPad = () => ", f"const viewPad = () => {SMALL} ? 0 : ", 1),   # on a phone the list is a sheet below
        ("Math.max(0.6, (stage.clientWidth", f"Math.max({SMALL} ? 0.4 : 0.6, (stage.clientWidth", 1),
    ],
    "js/hours.js": [("const picked = new Set()", "const picked = new Set(await window.demoPicked())", 1)],   # a filled page instead of an empty one
    "js/sky.js": [('get("hour"))', 'get("hour") ?? 14.5)', 1)],   # daylight at any time of day; ?hour=21 still works
}
DEMO_CSP = "default-src 'self'; script-src 'self' {hash}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'"
PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'"


def patched(text, name):
    for old, new, count in PATCHES.get(name, []):
        if text.count(old) != count:
            sys.exit(f"build: {name} changed, expected {count} x {old!r}, found {text.count(old)}")
        text = text.replace(old, new)
    return text


def demo_page(text, name, lang):
    up = "../" if lang != "en" else ""
    words = {"en": ("Get the app", "Back to the website"), "nl": ("Installeren", "Terug naar de website")}[lang]
    site = "../../nl/index.html" if lang == "nl" else "../index.html"
    inline = re.search(r'<script type="importmap">(.*?)</script>', text)
    if inline and up:
        text = text.replace(inline[1], inline[1].replace("./vendor/", "../vendor/"))
        inline = re.search(r'<script type="importmap">(.*?)</script>', text)
    digest = "'sha256-" + base64.b64encode(hashlib.sha256(inline[1].encode()).digest()).decode() + "'" if inline else ""
    text = text.replace('<html lang="en">', f'<html lang="{lang}">').replace("/api/icon", f"{up}icon.svg")
    text = re.sub(r'(href|src)="(app\.css|app\.js|hours\.css|js/)', lambda m: f'{m[1]}="{up}{m[2]}', text)
    head = (f'<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="{DEMO_CSP.format(hash=digest)}">\n  <meta name="robots" content="noindex">'
            f'\n  <script src="{up}demo-api.js" data-data="{up}data/{lang}" data-page="{name}"></script>')
    text = text.replace('<meta charset="utf-8">', head, 1).replace("</head>", f'  <link rel="stylesheet" href="{up}demo.css">\n</head>', 1)
    if name == "index":
        old = '<div class="top-right">'
        assert text.count(old) == 1, "top bar changed"
        text = text.replace(old, f'{old}\n      <a class="top-btn demo-back" href="{site}#install" target="_top" title="{words[1]}">{words[0]}</a>')
    return text


def record(out, seconds):
    jobs = [subprocess.Popen([sys.executable, str(SITE / "record.py"), str(out / l), l, str(seconds)]) for l in ("en", "nl")]
    if any(j.wait() for j in jobs):
        sys.exit("build: recording failed")


def landing(lang):
    """src/page.html with the texts of src/<lang>.json; {{key}} is plain text, {{{key}}} may hold markup."""
    words, up = json.loads((SITE / f"src/{lang}.json").read_text()), "../" if lang != "en" else ""
    words |= {"up": up, "csp": PAGE_CSP, "lang": lang, "demo": f"{up}demo/{'nl/' if lang == 'nl' else ''}index.html",
              "version": (ROOT / "CHANGELOG.md").read_text().split("## ")[1].split()[0],
              "agent_prompt": re.search(r"```text\n(.*?)```", (ROOT / "docs/install-with-an-agent.md").read_text(), re.S)[1].strip()}
    text = (SITE / "src/page.html").read_text()
    text = re.sub(r"\{\{\{(\w+)\}\}\}", lambda m: words[m[1]], text)
    return re.sub(r"\{\{(\w+)\}\}", lambda m: html.escape(words[m[1]]), text)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path); p.add_argument("--seconds", type=int, default=180); p.add_argument("--out", type=Path, default=SITE / "dist")
    a = p.parse_args()
    out = a.out.resolve()
    if out.exists():
        if not (out / ".built").exists():
            sys.exit(f"build: {out} was not made by this script, choose another folder")
        shutil.rmtree(out)
    demo = out / "demo"
    shutil.copytree(ROOT / "web", demo, ignore=shutil.ignore_patterns("*.html", ".*"))
    (out / ".built").touch(); (out / ".nojekyll").touch()
    for f in PATCHES:
        (demo / f).write_text(patched((demo / f).read_text(), f))
    for lang in ("en", "nl"):
        folder = demo if lang == "en" else demo / lang
        folder.mkdir(exist_ok=True)
        for name in ("index", "hours", "agents"):
            (folder / f"{name}.html").write_text(demo_page((ROOT / f"web/{name}.html").read_text(), name, lang))
    for f in ("demo-api.js", "demo.css"):
        shutil.copy(SITE / "src" / f, demo / f)
    sys.path.insert(0, str(ROOT))
    from server import icon
    from office import config
    (demo / "icon.svg").write_bytes(icon(dict(config.DEFAULTS)))
    if a.data:
        shutil.copytree(a.data, demo / "data")
    else:
        with tempfile.TemporaryDirectory() as t:
            record(Path(t), a.seconds); shutil.copytree(t, demo / "data")
    if (SITE / "src/page.html").exists():
        for lang in ("en", "nl"):
            folder = out if lang == "en" else out / lang
            folder.mkdir(exist_ok=True)
            (folder / "index.html").write_text(landing(lang))
        shutil.copytree(SITE / "src/assets", out / "assets")
        for f in ("agents.jpg", "departures.jpg", "social-preview.jpg"):
            shutil.copy(ROOT / "docs/images" / f, out / "assets" / f)
    print(f"built {out}: {sum(1 for f in out.rglob('*') if f.is_file())} files, {sum(f.stat().st_size for f in out.rglob('*') if f.is_file()) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
