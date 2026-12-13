# Phase 7 / 05 — Apply changes to the database

**Goal:** After spec edits the studio shows the migration plan and applies it on request.

**Tasks**
- `GET plan` (same text as MCP `db_plan`) and `POST apply` (admin; refused for destructive steps unless confirmed, like `--allow-apply`).
- Studio banner "spec changed, database not migrated" with the plan and an Apply button; result and errors as `code message` lines.
- The running app picks up the new model without a restart.

**Done when:** API + UI tests: add a field in the studio, apply, insert a record with the new field; push.

**Out of scope:** Data migrations beyond what `db_apply` already does.
