#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Progress summary: completed steps per phase (from docs/STATUS.md) and test count.

Usage: python3 scripts/progress.py [--no-tests]
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ROW = re.compile(r"^\|\s*\[([^\]]+)\]\([^)]*\)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*$")
PHASE = re.compile(r"^## ((?:Faz|Phase) \d+)\b")


def steps():
    phase = None
    out = []
    for line in (ROOT / "docs/STATUS.md").read_text(encoding="utf-8").splitlines():
        m = PHASE.match(line)
        if m:
            phase = m.group(1)
            continue
        m = ROW.match(line)
        if m and phase:
            out.append((phase, m.group(1), m.group(2).lower(), m.group(3)))
    return out


def test_count():
    try:
        r = subprocess.run(
            ["pnpm", "-s", "exec", "vitest", "run", "--reporter=json"],
            cwd=ROOT, capture_output=True, text=True, timeout=600,
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        return f"unavailable ({e.__class__.__name__})"
    try:
        data = json.loads(r.stdout[r.stdout.index("{"):])
    except ValueError:
        return "unavailable"
    return f"{data['numPassedTests']}/{data['numTotalTests']} passed"


def main():
    rows = steps()
    phases = {}
    for phase, name, state, commit in rows:
        p = phases.setdefault(phase, {"done": 0, "total": 0, "current": None})
        p["total"] += 1
        if state.startswith(("done", "tamam")):
            p["done"] += 1
        elif p["current"] is None:
            p["current"] = f"{name} ({state})"
    for phase, p in phases.items():
        nxt = f", next: {p['current']}" if p["current"] else ""
        print(f"{phase}: {p['done']}/{p['total']} steps done{nxt}")
    if "--no-tests" not in sys.argv:
        print(f"tests: {test_count()}")


if __name__ == "__main__":
    main()
