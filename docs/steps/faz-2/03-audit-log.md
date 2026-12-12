# Phase 2 / 03 — Audit log

**Goal:** Every change is recorded with who, when and what changed.

**Tasks**
- `sd_core.audit` (tenant, user, object, record id, action insert|update|delete, changes jsonb {field: [old, new]}, at); index on (tenant, object, record id, at).
- Written by the record service in the same transaction; child table changes summarized per field.
- `history(ctx, object, id, { limit })` in the record service (respects read permission).

**Done when:** Tests: insert/update/delete entries, diff content, rollback leaves no entry; push.

**Out of scope:** Retention policies, audit UI.
