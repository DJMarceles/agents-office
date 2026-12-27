"""The Mac app can only be built on a Mac; this checks everywhere what must match between the app and the office."""
import os
import plistlib
import re
import subprocess

from office.config import ROOT

APP = os.path.join(ROOT, "mac-app")


def read(*names):
    with open(os.path.join(ROOT, *names), encoding="utf-8") as fh:
        return fh.read()


def test_app_recognises_our_own_server():
    swift, server = read("mac-app", "main.swift"), read("server.py")
    assert 'hasPrefix("AgentsOffice/")' in swift and "AgentsOffice/" in server
    assert 'said["office"]' in swift and '"office"' in server and ".prefix(12)" in swift and "[:12]" in server


def test_app_runs_what_is_in_the_folder():
    swift = read("mac-app", "main.swift")
    for path in re.search(r'newestChange\(\["server\.py"(.*?)\]', swift).group(1).replace('"', "").replace(" ", "").strip(",").split(","):
        assert path == "office.local.json" or os.path.exists(os.path.join(ROOT, path)), path      # your own settings are not in git


def test_texts_for_macos_exist_in_both_languages():
    with open(os.path.join(APP, "Info.plist"), "rb") as fh:
        info = plistlib.load(fh)
    asked = {k for k in info if k.endswith("UsageDescription")}
    assert asked and asked == set(re.findall(r'^"(\w+)" = ".+";$', read("mac-app", "nl.lproj", "InfoPlist.strings"), re.M))
    assert f'ID="{info["CFBundleIdentifier"]}"' in read("mac-app", "install.sh") and "OfficeFolder" not in info


def test_every_text_in_the_app_is_translated():
    swift = read("mac-app", "main.swift")
    assert len(re.findall(r'\bT\("', swift)) == len(re.findall(r'\bT\("(?:[^"\\]|\\.)*",\s*"(?:[^"\\]|\\.)+"\)', swift))


def test_install_script_is_valid_and_only_for_macos():
    assert subprocess.run(["bash", "-n", os.path.join(APP, "install.sh")]).returncode == 0
    assert os.access(os.path.join(APP, "install.sh"), os.X_OK)


def test_a_failed_swap_leaves_the_app_you_had(tmp_path):
    swap = re.search(r"^# Swap:.*?^# Swapped\.$", read("mac-app", "install.sh"), re.M | re.S).group(0)
    for fails in ("none", "1", "2", "3"):
        dest = tmp_path / fails
        for where, text in ((dest / "A.app", "old"), (dest / "tmp" / "A.app", "new")):
            where.mkdir(parents=True)
            (where / "x").write_text(text)
        script = f'set -euo pipefail; n=0; mv() {{ n=$((n+1)); [ "$n" != "{fails}" ] || return 1; command mv "$@"; }}\n' \
                 f'DEST="$1"; NAME=A; TMP="$DEST/tmp"; NEW="$TMP/A.app"; APP="$DEST/A.app"\n{swap}'
        done = subprocess.run(["bash", "-c", script, "x", str(dest)], capture_output=True)
        assert (done.returncode == 0) == (fails == "none")
        assert (dest / "A.app" / "x").read_text() == ("new" if fails == "none" else "old") and ".A.new" not in os.listdir(dest)


def test_install_says_why_signing_failed(tmp_path):
    line = "\n".join(ln for ln in read("mac-app", "install.sh").splitlines() if "codesign --" in ln)
    fake = tmp_path / "codesign"
    fake.write_text('#!/bin/sh\necho "no identity" >&2\nexit 1\n')
    fake.chmod(0o755)
    done = subprocess.run(["bash", "-c", "set -euo pipefail; NEW=x\n" + line], capture_output=True, text=True, env={**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}"})
    assert done.returncode == 1 and "no identity" in done.stdout and "Nothing was changed" in done.stdout


def test_an_open_app_is_recognised_in_any_folder():
    script = read("mac-app", "install.sh")
    line = next((ln.strip() for ln in script.splitlines() if ln.strip().startswith("LITERAL=")), 'LITERAL="$APP"')
    assert 'pgrep -f "$LITERAL/' in script
    for folder in ("/Applications", "/Users/me/Apps (test)", "/Users/me/a+b [1] {x} $5 ^.*?|c", "/Users/me/back\\slash"):
        out = subprocess.run(["bash", "-c", f'set -euo pipefail; APP="$1"\n{line}\nprintf "%s\\n" "$APP/Contents/MacOS/x" | grep -cE "$LITERAL/Contents/MacOS/"', "x", folder], capture_output=True, text=True)
        assert out.stdout.strip() == "1", folder
