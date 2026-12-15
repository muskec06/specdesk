# Phase 9 / 08a — Agent eval with a real model again

**Goal:** Re-measure the main claim (agents build apps correctly with few tokens) on the
current guide and tools; the last real-model run was at the end of Phase 6 (8 tasks).

**User decision (2026-12-15):** add this check before release. Model: the internal Sonnet
subagents through the shell bridge (D-090), as in faz-6/07; OpenRouter later.

**Tasks**
- Run all eval tasks (now 11, incl. studio-extend and add-package) N=3 times with real
  subagents; store results under packages/evals/results/.
- Compare with the Phase 6 baseline: pass rate, median tokens, calls, tool errors per task.
- Fix the top failure causes (guide, tool text, hints) within the llms.txt and tools/list
  budgets; rerun the failing tasks.

**Done when:** results table in STATUS/report with pass rate ≥ 10/11 and median tokens per
task < 10k, or the gaps listed with causes; push.

**Out of scope:** Other providers; new eval tasks beyond what a found gap needs.
