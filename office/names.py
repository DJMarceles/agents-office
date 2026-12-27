"""Your own name and kind of space per project.

Everything in the office hangs on the folder of a project: hours, commits and links. The name is only what you see.
Order: a name you type in the office, then the name from the Codex app, then the name of the folder.
Claude does not keep a changed project name on this computer, so you type that one in the office.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time

PID = re.compile(r"p-[0-9a-f]{10}")
SPACES = ("office", "studio")
MAX_STATE = 64 * 1024 * 1024


def word_in(word: str, name: str) -> bool:
    """Does a word in the name start with this word? With = in front the whole word has to match: =track is not tracker."""
    whole, word = word.startswith("="), word.lstrip("=").lower()
    return bool(word) and bool(re.search(r"(?<![a-z])" + re.escape(word) + (r"(?![a-z])" if whole else ""), name.lower()))


def clean(name) -> str:
    """One line, without invisible characters, at most 60 characters."""
    if not isinstance(name, str):
        return ""
    return " ".join("".join(c if c.isprintable() else " " for c in name).split())[:60].strip()


def codex_names(state) -> dict:
    """{folder: name} from the Codex app. OpenAI does not document this file, so everything we do not recognise is skipped."""
    out: dict = {}
    if not isinstance(state, dict):
        return out

    def add(path, name):
        if isinstance(path, str) and path.startswith("/") and clean(name):
            out[path.rstrip("/") or "/"] = clean(name)
    labels = state.get("electron-workspace-root-labels")
    if isinstance(labels, dict):
        for path, name in labels.items():
            add(path, name)
    local = state.get("local-projects")
    for p in local.values() if isinstance(local, dict) else local if isinstance(local, list) else ():
        roots = p.get("rootPaths") if isinstance(p, dict) else None
        if isinstance(roots, list) and len(roots) == 1:      # with more folders there is no telling which one has this name
            add(roots[0], p.get("name"))
    return out


class NameBook:
    def __init__(self, cfg: dict, project_id):
        folder, codex = cfg.get("hours_dir") or "", cfg.get("codex_sessions_dir") or ""
        self.project_id = project_id
        self.words = [str(w) for w in cfg.get("studio_words") or ()]
        self.path = os.path.join(folder, "projects.json") if folder else ""
        self.codex_path = os.path.join(os.path.dirname(codex.rstrip("/")), ".codex-global-state.json") if codex else ""
        self.lock = threading.Lock()
        self.names: dict = {}
        self.spaces: dict = {}
        self._codex: dict = {}
        self._stamp, self._looked = None, 0.0
        self._unread, self._again = False, 0.0      # the file is there but could not be read
        self._load()

    def _load(self):
        self._unread = False
        try:
            with open(self.path, encoding="utf-8") as fh:
                d = json.load(fh)
            names, spaces = d["names"], d["spaces"]
            self.names = {k: clean(v) for k, v in names.items() if PID.fullmatch(k) and clean(v)}
            self.spaces = {k: v for k, v in spaces.items() if PID.fullmatch(k) and v in SPACES}
        except FileNotFoundError:
            pass
        except OSError:              # no permission, for example: that says nothing about what is in it, so leave it alone
            self._unread, self._again = True, time.monotonic() + 5
        except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
            if self.path and os.path.exists(self.path):
                try:
                    os.replace(self.path, f"{self.path}.broken-{int(time.time())}")   # keep it, do not overwrite
                except OSError:
                    pass

    def _save(self, names: dict, spaces: dict):
        """First the file, then the memory: what could not be saved is not shown either."""
        if self.path:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with open(self.path + ".tmp", "w", encoding="utf-8") as fh:
                json.dump({"names": names, "spaces": spaces}, fh, ensure_ascii=False, indent=1)
            os.replace(self.path + ".tmp", self.path)
        self.names, self.spaces = names, spaces

    def _from_codex(self) -> dict:
        now = time.monotonic()
        if self.codex_path and now >= self._looked:
            self._looked = now + 5
            try:
                st = os.stat(self.codex_path)
                stamp = (st.st_mtime_ns, st.st_size)
                if stamp != self._stamp and st.st_size <= MAX_STATE:
                    with open(self.codex_path, encoding="utf-8") as fh:
                        self._codex = codex_names(json.load(fh))
                    self._stamp = stamp
            except FileNotFoundError:
                self._codex, self._stamp = {}, None
            except (OSError, ValueError, RecursionError):
                pass      # the app may be writing right now: try again later, until then the previous names
        return self._codex

    def own(self, key: str) -> str:
        return self.names.get(self.project_id(key), "")

    def name(self, key: str) -> str:
        """The name you gave, here or in Codex; empty if there is none."""
        with self.lock:
            if self._unread and time.monotonic() >= self._again:
                self._load()
            return self.own(key) or ("" if key.startswith("cloud:") else self._from_codex().get(key, ""))

    def space(self, key: str) -> str:
        return self.spaces.get(self.project_id(key), "")

    def studio(self, key: str, *texts: str) -> bool:
        """Music studio or office? Your own choice wins; otherwise a word from "studio_words" in the folder, name or category decides."""
        space = self.space(key)
        return space == "studio" if space else any(word_in(w, text) for w in self.words for text in texts)

    def _set(self, which: str, pid: str, value: str):
        with self.lock:
            if self._unread:
                self._load()
            if self._unread:
                raise OSError("projects.json cannot be read right now")      # saving now would wipe the names that are in it
            books = {"names": dict(self.names), "spaces": dict(self.spaces)}
            if value:
                books[which][pid] = value
            else:
                books[which].pop(pid, None)
            self._save(**books)

    def set_name(self, pid: str, name) -> bool:
        if not PID.fullmatch(pid or "") or not isinstance(name, str):
            return False
        self._set("names", pid, clean(name))
        return True

    def set_space(self, pid: str, space) -> bool:
        if not PID.fullmatch(pid or "") or space not in ("", *SPACES):
            return False
        self._set("spaces", pid, space)
        return True
