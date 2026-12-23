import pytest

from office.redact import MASK, cmd_head, redact, safe_path


def test_strips_known_secret_formats():
    samples = [
        "sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv",
        "sk-proj-1234567890abcdefghij",
        "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
        "xoxb-123456789012-abcdefghijkl",
        "AKIAIOSFODNN7EXAMPLE",
        "Bearer eyJhbGciOiJIUzI1NiJ9abc.def",
        "0123456789abcdef0123456789abcdef01234567",
        "dGhpcyBpcyBhIHZlcnkgc2VjcmV0IHRva2VuIHZhbHVlIQ==",
    ]
    for s in samples:
        out = redact(f"x {s} y")
        assert s not in out, out
        assert MASK in out


def test_env_assignments_masked():
    out = redact("OPENAI_API_KEY=abc123 DATABASE_URL=postgres://u:p@h/db python run.py")
    assert "abc123" not in out and "postgres" not in out
    assert "OPENAI_API_KEY=" + MASK in out


def test_flags_and_basic_auth_urls():
    assert "hunter2" not in redact("mysql --password hunter2 db")
    assert "pw123" not in redact("git clone https://user:pw123@github.com/x/y")


def test_safe_path_relative_or_basename():
    assert safe_path("/work/demo/src/app.py", "/work/demo") == "src/app.py"
    assert safe_path("/etc/secret/config.yaml", "/work/demo") == "config.yaml"
    assert safe_path("/Users/someone/a/b/c/d/e.py", None) == "e.py"
    assert safe_path("a/b/c/d/e.py") == "…/d/e.py"


def test_cmd_head_is_short_and_clean():
    long_cmd = "python3 " + " ".join(["--flag"] * 50)
    assert len(cmd_head(long_cmd)) <= 80
    head = cmd_head("cat /Users/someone/Projects/app/src/main.py && pytest", "/Users/someone/Projects/app")
    assert head == "cat src/main.py && pytest"
    h = cmd_head("python3 - <<'EOF'\nprint('private body')\nEOF")
    assert "private" not in h
    assert "abc" not in cmd_head("export TOKEN=abc && ls")


def test_paths_are_not_mistaken_for_secrets():
    assert cmd_head("ls src/components/navigation/header_section.tsx") == "ls src/components/navigation/header_section.tsx"


@pytest.mark.parametrize("cmd", [
    "git clone https://bob:hunter2@example.com/r.git", "git push https://x-access-token:hunter2@example.com/a/b main", "git clone https://hunter2@example.com/a/b",
    "psql 'postgres://admin:hun/hunter2@db/x'", "mongosh mongodb+srv://a:hunter2@h/x", "redis-cli -u redis://:hunter2@h:6379/0", "redis-cli -a hunter2 ping",
    "curl -H 'Authorization: Token hunter2' https://x.example/a", ["curl", "-H", "Authorization: Token hunter2 x"], "curl -H 'Cookie: a=1; b=hunter2' h",
    "curl -u admin:hunter2 https://x.example", "curl -su 'admin:is hunter2' h", "curl --user=bob:hunter2 h", "curl -H 'X-Api-Key: hunter2' h", 'curl -H "PRIVATE-TOKEN: hunter2" h',
    "docker login -u bob -p hunter2 reg.example", "sshpass -p hunter2 ssh a@b", "mysql -uroot -phunter2 db", "tool --access-token hunter2 x", "curl https://hooks.example/services/T0/B0/hunter2",
])
def test_no_password_in_a_shortened_command(cmd):
    assert "hunter2" not in cmd_head(cmd)


def test_ordinary_commands_stay_readable():
    assert cmd_head("docker run -p 8080:80 img") == "docker run -p 8080:80 img"
    assert cmd_head("open http://localhost:3000/a?b=c && ls") == "open http://localhost:3000/… && ls"
    assert cmd_head("python3 -u main.py") == "python3 -u main.py"
    assert redact("fix(auth): token refresh") == "fix(auth): token refresh"
