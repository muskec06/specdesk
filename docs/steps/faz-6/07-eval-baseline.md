# Phase 6 / 07 — Model baseline

**Goal:** First real measurement: success rate and tokens per task with a real model.

**User decision (2026-12-13):** use the internal Sonnet model (Claude Code subagents) for now; try OpenRouter later. Subagents reach the tools through the shell bridge `packages/evals/src/agent-cli.ts` (D-090).

**Tasks**
- Wire the chosen provider into the `model` adapter (key from environment, never in the repo).
- Run each task N times (default 3), report pass rate, median tokens and tool calls per task; store results under `evals/results/` (no transcripts with secrets).
- Fix the top 3 agent failure causes found (tool text, error hints, guide), rerun.
- Optional nightly/manual workflow with a spend cap.

**Done when:** Baseline table in the phase report; push.

**Out of scope:** Comparing many providers.
