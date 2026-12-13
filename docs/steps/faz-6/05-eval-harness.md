# Phase 6 / 05 — Eval harness

**Goal:** Measure how well an agent builds apps with specdesk: success rate and tokens per task (D-080).

**Tasks**
- `evals/` package: tasks are data (`evals/tasks/<name>.yaml`: prompt, starting files, acceptance checks: `check` clean, `db apply` ok, API scenario script, render snapshot contains …).
- Runner gives an agent adapter the MCP tools in a temp dir, enforces limits (turns, tokens, time), then scores: pass/fail per acceptance check, tokens in/out, tool calls, wall time; writes `evals/out/<run>.json` and a short table.
- Adapters: `replay` (plays a recorded tool-call script; runs in CI to test the harness and keep tasks solvable) and `model` (provider-neutral interface; no provider wired in this step).
- Manual fixes are not allowed: a run passes only from the agent's own tool calls.

**Done when:** Harness tests with the replay adapter (pass, fail, limit hit); CI runs replay evals; push.

**Out of scope:** Calling a paid model API (07), leaderboard UI.
