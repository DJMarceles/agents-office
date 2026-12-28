"""Both landing pages use the original Marcèles AI artwork."""
import hashlib
import re

import pytest

from test_site import dist


@pytest.mark.parametrize("path", ["index.html", "nl/index.html"])
def test_header_and_favicon_use_original_logo(dist, path):
    page = dist / path
    html = page.read_text(encoding="utf-8")
    header = html.split("<header", 1)[1].split("</header>", 1)[0]
    images = re.findall(r'<img\b[^>]*\bsrc="([^"]+)"', header)
    icons = re.findall(r'<link rel="icon"[^>]*\bhref="([^"]+)"', html)
    logo = dist / "assets/marceles-ai.png"
    for links in (images, icons):
        assert [(page.parent / link).resolve() for link in links] == [logo]
    assert hashlib.sha256(logo.read_bytes()).hexdigest() == "2fc23d16173c37afeb5cc7fc222e5f502d8dc20a37aaecf4ea7eb5248ece594b"
