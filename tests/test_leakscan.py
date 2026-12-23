import importlib.util
import os
import subprocess

from conftest import ROOT

spec = importlib.util.spec_from_file_location("leakscan", os.path.join(ROOT, "tools", "leakscan.py"))
leakscan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(leakscan)


def found(text, name="a.txt", words=()):
    data = text if isinstance(text, bytes) else text.encode()
    return [what for _n, what, _p in leakscan.scan(name, data, [], list(words))]


def test_finds_private_data():
    # Put together here, so that this file itself stays clean.
    assert found("k = sk-" + "a1B2" * 6) == ["key or password"]
    assert found("-----BEGIN RSA " + "PRIVATE KEY-----") == ["key or password"]
    assert found("mail jane@" + "company.nl") == ["e-mail address"]
    assert found("/Users/" + "jane/work") == ["home folder"]
    assert found("https://" + "relay.somewhere.app/v1") == ["unknown web address"]
    assert found("https://claude.ai/" + "code/session_" + "0" * 20) == ["link to a conversation"]
    assert found("for Globex", words=["globex"]) == ["word from your own list"]
    assert found("", name="notes-globex.md", words=["globex"]) == ["word from your own list in the file name"]


def test_never_in_git():
    for name in ("office.local.json", "cloud.json", "data/hours/x.json", ".env.local", ".leakwords"):
        assert found("{}", name=name) == ["this file must never be in git"]


def test_pictures_and_unknown_files():
    chunk = lambda kind, data=b"": len(data).to_bytes(4, "big") + kind + data + b"0000"  # noqa: E731
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", b"x" * 13)
    assert found(png + chunk(b"IEND"), name="a.png") == []
    assert found(png + chunk(b"tEXt", b"Author\0Jane"), name="a.png") == ["hidden information in a picture"]
    assert found(b"\xff\xfe\x00", name="a.bin") == ["unknown kind of file, cannot be checked"]


def test_ordinary_text_is_clean():
    assert found("see https://docs.github.com and you@example.com, /Users/you/Projects, noreply@anthropic.com") == []


def test_this_project_is_clean():
    if subprocess.run(["git", "-C", ROOT, "rev-parse"], capture_output=True).returncode == 0:
        assert leakscan.main([]) == 0
