# Phase 5 / 02c — Computed and fetched values in the UI, backfill

**Goal:** Forms show computed values live; old rows get values when an expression changes.

**Tasks**
- UI form: live preview of computed fields with the same evaluator (client values are shown, never sent); fetched values fill when a link is picked.
- `specdesk db plan/apply`: when a computed expression (or a field it reads) changes, recompute stored values per tenant in batches; reported in the plan.
- Text render marks computed fields (`=`) so agents know they are not editable.

**Done when:** jsdom tests for live totals and fetch-on-pick; db backfill test; goldens; push.

**Out of scope:** Hooks.
