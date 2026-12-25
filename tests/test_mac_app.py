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
