# Phase 5 / 02d — Backfill computed values

**Goal:** Stored computed values stay right when an expression changes.

**Tasks**
- Physical schema records each computed column's expression (and fetch spec), so `db plan` sees a change.
- `specdesk db plan/apply`: a changed expression (or a new computed field) adds a "recompute <object>.<field>" step; apply recomputes per tenant in batches of 500 inside the migration, without bumping versions or writing audit rows.
- Text of the plan stays one line per step.

**Done when:** db plan/apply tests (new computed field, changed expression, child-row field); push.

**Out of scope:** Recomputing when a fetched source changes (values are copies by design, D-067).
