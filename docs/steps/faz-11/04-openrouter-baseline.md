# Phase 11 / 04 — Eval baseline across model families (OpenRouter)

**Goal:** The agent eval runs against several model families through OpenRouter, so the platform is not tuned to one model.

**Tasks**
- `modelAdapter` over OpenRouter's chat API with tool calls; the same bridge tools and briefs as the subagent runs.
- Models and run count from a config file; a cost cap per run set by the user.
- Results in packages/evals/results with model, tokens and cost; README table beside the Sonnet subagent baseline.
- The `db_apply` check fails when the scorer itself has to migrate (a run must migrate on its own).
- Fixes for problems that several models share (tool texts, error hints), each with a regression task.

**Done when:** the 12 tasks ran on the models the user chose, results committed; push.

**Out of scope:** Fine-tuning, hosted eval dashboards.
