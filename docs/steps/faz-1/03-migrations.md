# Phase 1 / 03 — Schema diff and migrations

**Goal:** Change a live database safely when the spec changes (D-018).

**Tasks**
- `sd_meta.schema_snapshot`: the physical schema last applied, per tenant-independent app.
- `diff(old, new): MigrationOp[]` — create/drop table, add/drop/alter column, nullability, CHECK and index changes.
- Renames only through an explicit `renamed_from: <old>` key on objects and fields (spec addition); without it a rename is drop + add.
- Destructive ops (drop, type narrowing) are refused unless `allowDestructive`; refusals are diagnostics with a hint.
- `planMigration()` returns SQL + a short text plan; `applyMigration()` runs it in one transaction and stores the new snapshot.
- CLI: `specdesk db plan <dir>` and `specdesk db apply <dir>` (`DATABASE_URL`, or `--pglite <path>` for a local file database).

**Done when:** Tests cover add field, add object, rename via `renamed_from`, refused drop, type change; push.

**Out of scope:** Data migrations/scripts, CRUD.
