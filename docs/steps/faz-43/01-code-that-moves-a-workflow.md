# Phase 43 / 01 — Code that moves a workflow

**Goal:** a lease starts and ends by itself, and still has its steps and buttons.

**Tasks**

- `ctx.records.transition(object, id, name, values)` in jobs and hooks: the transition as people run it, with its hook, rules, history and emails, in the transaction of the write; no waiting for approvals. `concepts.md` promises it already.
- DV014 in code of the app says that name in place of the address of the API.
- `hooks/_types.d.ts` knows the names of transitions; `jobs run --dry-run` shows the step.
- What keeps a transition from calling itself for ever.

**Done when:** a nightly job starts and ends leases of a workflow, and the flat follows.

**Out of scope:** transitions by date in the spec without code: first see how often it is written.

**Where:** `packages/core/src/hooks/types.ts` (`HookContext`, `JobContext`), `jobs/runner.ts`, `data/record-steps.ts`, `packages/cli/src/types.ts` for `_types.d.ts`.
