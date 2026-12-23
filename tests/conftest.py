import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
FIX = os.path.join(ROOT, "tests", "fixtures")

CLAUDE_FILE = os.path.join(FIX, "claude", "-work-demo", "11111111-2222-3333-4444-555555555555.jsonl")
CODEX_FILE = os.path.join(FIX, "codex", "2026", "12", "20",
                          "rollout-2026-12-20T09-00-00-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl")
PRIVATE_MARKERS = ["SECRET TASK", "PRIVATE", "hunter2", "SECRET FILE", "sk-ant-api03", "sk-proj-abc",
                   "abcdef1234567890xyz"]


@pytest.fixture
def cfg(tmp_path):
    from office.config import load_config
    from office.tail import clear_cache
    clear_cache()
    return load_config(path=os.path.join(tmp_path, "none.json"), overrides={
        "claude_projects_dir": os.path.join(FIX, "claude"),
        "codex_sessions_dir": os.path.join(FIX, "codex"),
        "project_dirs": [str(tmp_path / "projects")],
        "bots_dirs": [os.path.join(FIX, "agents")],
        "bots_file": str(tmp_path / "bots.json"),
        "visible_hours": 24 * 365 * 50,
        "sse_interval": 0.1,
    })
