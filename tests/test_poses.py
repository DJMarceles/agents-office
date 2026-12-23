"""Every pose of the androids: it exists, gives real numbers everywhere, and bends elbows and knees the right way."""
import json
import os
import re
import shutil
import subprocess

import pytest

from conftest import ROOT

JS = os.path.join(ROOT, "web", "js")
WORK = {"typing", "reading", "testing", "waiting", "thinking", "mixing"}
SPORT = {"ski", "row", "wallball", "burpee", "push", "pull", "stride", "carry", "carryrest", "lunge", "lungerest"}
YOGA = {"lotus", "tree", "warrior", "rest"}


def read(name):
    with open(os.path.join(JS, name), encoding="utf-8") as fh:
        return fh.read()


def breaks():
    """The spots where agents take a break, as they are in the code (sport and yoga have movements of their own)."""
    src = read("garden.js") + read("breaks.js")
    acts = set(re.findall(r'add\("(\w+)", [\d-]', src)) | set(re.findall(r'act: "(\w+)"', src))
    return (acts - {"canteen"}) | {"coffee", "lunch", "sun", "chat", "lounge", "gaming"}


def every():
    return sorted(WORK | SPORT | YOGA | breaks())


def test_every_pose_exists():
    src = read("poses.js")
    assert not [a for a in every() if f'case "{a}"' not in src]
    assert not [a for a in re.findall(r'do: (?:s\.side \? )?"(\w+)"', read("gym.js")) if f'case "{a}"' not in src]


def test_poses_give_valid_stances(tmp_path):
    node = shutil.which("node")
    if not node:
        pytest.skip("node is missing")
    shutil.copy(os.path.join(JS, "poses.js"), tmp_path / "poses.mjs")
    (tmp_path / "loop.mjs").write_text("""
import { poseTarget, KEYS, headTop } from './poses.mjs';
const wrong = [], acts = JSON.parse(process.argv[2]);
for (const act of [...acts, 'idle', 'unknown']) for (const mode of ['stand', 'sit', 'lie', 'walk']) for (const side of [0, 1]) for (const v of [0.1, 0.5, 0.9]) {
  const st = { t: 0, phase: 0, v };
  for (let i = 0; i < 180; i++) {
    const { P, k, pp } = poseTarget({ mode, act, side, clock: i * 0.11, speed: i % 5 }, i * 0.07, st, 0.05), where = `${act} ${mode} ${i}`;
    if (KEYS.some((q) => !Number.isFinite(P[q])) || !(k > 0) || (pp && !pp.every(Number.isFinite))) { wrong.push(where + ' not a number'); break; }
    if (P.kL < -0.01 || P.kR < -0.01 || P.eL > 0.01 || P.eR > 0.01) { wrong.push(where + ' bends the wrong way'); break; }
    if (Object.keys(P).length !== KEYS.length) { wrong.push(where + ' unknown joint'); break; }
  }
  if (!(headTop(mode) > 0.5)) wrong.push(mode);
}
console.log(JSON.stringify(wrong));
""", encoding="utf-8")
    p = subprocess.run([node, str(tmp_path / "loop.mjs"), json.dumps(every())], capture_output=True, text=True, timeout=60)
    assert p.returncode == 0, p.stderr
    assert json.loads(p.stdout) == []
