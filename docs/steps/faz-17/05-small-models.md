# Phase 17 / 05 — Fewer calls for smaller models

**Goal:** A model below Sonnet passes more tasks within the same limits.

**Tasks**
- Baseline: a Haiku subagent on six eval tasks (its earlier runs failed at the call limit).
- Cut what those runs waste: tool descriptions, guide, answers that force another call; free
  room in the tools list and the guide without raising their budgets.
- Rerun the same tasks, and a Sonnet spot check for regressions.

**Done when:** the pass rate and calls before and after are in packages/evals/results.

**Out of scope:** paid OpenRouter runs, unless the user agrees to the cost.
