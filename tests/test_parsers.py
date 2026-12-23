import json

from conftest import CLAUDE_FILE, CODEX_FILE, PRIVATE_MARKERS
from office.claude import parse_claude
from office.classify import classify_command, outcome_of
from office.codex import parse_codex
from office.events import public_events
from office.tail import cached_parse, iter_json, read_tail_lines


def _parse(path, parser):
    return parser(iter_json(read_tail_lines(path, 524288)), path)


def test_claude_parser_events_and_meta():
    s = _parse(CLAUDE_FILE, parse_claude)
    assert s["session_id"] == "11111111-2222-3333-4444-555555555555"
    assert s["cwd"] == "/work/demo"
    assert s["branch"] == "feature/login"
    kinds = [(e["kind"], e["tool"]) for e in s["events"]]
    assert ("prompt", "") in kinds
    assert ("reading", "Read") in kinds and ("reading", "Grep") in kinds
    assert ("coding", "Edit") in kinds
    assert ("testing", "Bash") in kinds
    assert kinds[-1] == ("waiting", "AskUserQuestion")
    read = next(e for e in s["events"] if e["tool"] == "Read")
    assert read["target"] == "src/app.py"
    edit = next(e for e in s["events"] if e["tool"] == "Edit")
    assert edit["target"] == "src/auth/login.py"


def test_claude_test_results_pass_and_fail():
    s = _parse(CLAUDE_FILE, parse_claude)
    results = [e.get("result") for e in s["events"] if e["kind"] == "testing"]
    assert results == ["fail", "pass"]


def test_claude_no_private_text():
    s = _parse(CLAUDE_FILE, parse_claude)
    blob = json.dumps(public_events(s["events"]))
    for m in PRIVATE_MARKERS:
        assert m not in blob, m
    assert "password" not in blob  # the grep pattern is not shown


def test_codex_parser_events_and_meta():
    s = _parse(CODEX_FILE, parse_codex)
    assert s["session_id"] == "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    assert s["cwd"] == "/work/shop" and s["model"] == "gpt-6"
    kinds = [e["kind"] for e in s["events"]]
    assert kinds[0] == "start" and kinds[-1] == "done"
    assert "reading" in kinds and "coding" in kinds and "testing" in kinds
    patch = next(e for e in s["events"] if e["tool"] == "apply_patch")
    assert patch["target"] == "src/cart.py"
    tests = [e for e in s["events"] if e["kind"] == "testing"]
    assert tests[0]["result"] == "pass"
    assert tests[1]["result"] == "fail"  # ruff: Found 2 errors (via exec)
    assert tests[1]["target"].startswith("ruff check")
    blob = json.dumps(public_events(s["events"]))
    for m in PRIVATE_MARKERS:
        assert m not in blob


def test_classify_commands():
    assert classify_command("cd x && pytest -q") == "testing"
    assert classify_command("npm test") == "testing"
    assert classify_command("npx playwright test") == "testing"
    assert classify_command("rg foo src") == "reading"
    assert classify_command("sed -n 1,20p a.py") == "reading"
    assert classify_command("sed -i s/a/b/ a.py") == "coding"
    assert classify_command("cat > a.py <<EOF\npytest\nEOF") == "coding"
    assert classify_command("python build.py") == "running"
    assert outcome_of("3 passed in 0.1s") == "pass"
    assert outcome_of("1 failed, 2 passed") == "fail"
    assert outcome_of("0 failed, 2 passed") == "pass"
    assert outcome_of("", is_error=True) == "fail"
    assert outcome_of("weird") is None


def test_tail_reads_only_end(tmp_path):
    p = tmp_path / "big.jsonl"
    with open(p, "w") as fh:
        for i in range(5000):
            fh.write(json.dumps({"i": i, "pad": "x" * 100}) + "\n")
    lines = read_tail_lines(str(p), 4096)
    recs = list(iter_json(lines))
    assert recs and recs[-1]["i"] == 4999
    assert len(recs) < 50  # only the tail; the first (half) line is skipped
    calls = []

    def parser(records, path):
        calls.append(1)
        return {"n": sum(1 for _ in records)}

    a = cached_parse(str(p), 4096, parser)
    b = cached_parse(str(p), 4096, parser)
    assert a is b and len(calls) == 1 and a["truncated"] is True
