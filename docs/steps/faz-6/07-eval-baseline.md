# Phase 6 / 07 — Model baseline

**Goal:** First real measurement: success rate and tokens per task with a real model.

**Needs a user decision first:** which model API/provider, account and budget (paid external service; CLAUDE.md). Until then this step stays `blocked` and the next pending step runs.

**Tasks**
- Wire the chosen provider into the `model` adapter (key from environment, never in the repo).
- Run each task N times (default 3), report pass rate, median tokens and tool calls per task; store results under `evals/results/` (no transcripts with secrets).
- Fix the top 3 agent failure causes found (tool text, error hints, guide), rerun.
- Optional nightly/manual workflow with a spend cap.

**Done when:** Baseline table in the phase report; push.

**Out of scope:** Comparing many providers.
