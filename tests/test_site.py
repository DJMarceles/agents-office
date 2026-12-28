"""The website: builds from the current office, needs no server and holds nothing but sample data."""
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def dist(tmp_path_factory):
    out = tmp_path_factory.mktemp("site") / "dist"
    run = subprocess.run([sys.executable, str(ROOT / "site/build.py"), "--seconds", "4", "--out", str(out)], capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stdout + run.stderr
    return out


def test_every_page_and_file_it_points_to_exists(dist):
    pages = list(dist.rglob("*.html"))
    assert len(pages) == 8
    for page in pages:
        text = page.read_text()
        assert "{{" not in text and "Content-Security-Policy" in text and ('="/api/' not in text)
        for link in re.findall(r'(?:src|href|data-data)="([^"#:]+)(?:#\w+)?"', text):
            assert (page.parent / link).resolve().exists(), f"{page.name}: {link}"


def test_demo_knows_every_call_of_the_office(dist):
    api = (dist / "demo/demo-api.js").read_text()
    calls = set()
    for f in (ROOT / "web").rglob("*.js"):
        calls |= set(re.findall(r"[\"'`]/api/([a-z/-]+)", f.read_text()))
    missing = {c for c in calls if f'case "{c}"' not in api} - {"icon", "logo", "events", "category", "cloud-link"}   # the last two say no
    assert not missing


def test_recording_holds_no_real_folder(dist):
    for f in (dist / "demo/data").rglob("*.json"):
        assert not re.search(r"/tmp/|/private/|/root|/home/|/Users/(?!you)", f.read_text()), f
