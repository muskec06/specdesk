# Phase 6 / 06 — Eval task set

**Goal:** Tasks that cover what users ask agents to do, with a replay solution for each.

**Tasks**
- 6–8 tasks, small to large: add a field with validation; add a list filter view; add a workflow with notify; add a computed total; write a before_save hook; add a dashboard KPI; build a 5-object app from a short brief (PROJECT §6 acceptance: no manual fixes).
- Each task: brief, acceptance checks, replay solution (recorded tool calls), expected token range note.
- Measure the replay solutions' tool-output tokens (what the agent would read) to find noisy outputs; trim the worst ones.

**Done when:** All tasks pass with the replay adapter in CI; token table in the step note; push.

**Out of scope:** Model runs (07).
