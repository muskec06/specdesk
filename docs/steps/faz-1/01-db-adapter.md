# Phase 1 / 01 — Database adapter

**Goal:** One small database interface that runs on PGlite in tests and on PostgreSQL in production (D-003, D-017).

**Tasks**
- packages/core/src/db: `Db` interface — `query(sql, params)`, `transaction(fn)`, `close()`; rows as plain objects.
- Adapters: `createPgliteDb()` (in-process, `@electric-sql/pglite`) and `createPgDb(url)` (`pg`).
- `sql` helpers: identifier quoting (`ident()`), parameter placeholders, a tiny tagged template that never interpolates values into text.
- Test helper: fresh PGlite database per test file; one smoke test (create table, insert, select, rollback).
- pg adapter is type-checked and unit-tested with a fake client only (no server in CI, D-011).

**Done when:** `pnpm check && pnpm test` green; push.

**Out of scope:** Spec → table mapping, migrations, CRUD.
