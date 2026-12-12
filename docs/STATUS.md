# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-1/05-field-validation
**Report counter:** 0/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-12 Phase 1 interim](reports/2026-12-12-faz-1-ara.md)
**Completed phases:** 0

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | active |
| 2 | API and authorization | pending |
| 3 | UI core (shell, list, form) | pending |
| 4 | View language (kanban, master-detail, dashboard, custom page) | pending |
| 5 | Business logic (hooks, workflow, computed fields) | pending |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 1 — Data layer

| Step | Status | Commit |
| --- | --- | --- |
| [01-db-adapter](steps/faz-1/01-db-adapter.md) | done | b25bd2d |
| [02-physical-schema](steps/faz-1/02-physical-schema.md) | done | 4a2dc0a |
| [03-migrations](steps/faz-1/03-migrations.md) | done | 97c7c1d |
| [04-crud-service](steps/faz-1/04-crud-service.md) | done | 87d0d15 |
| [05-field-validation](steps/faz-1/05-field-validation.md) | pending | |
| [06-naming-series](steps/faz-1/06-naming-series.md) | pending | |
| [07-purchasing-e2e](steps/faz-1/07-purchasing-e2e.md) | pending | |
| [08-faz-2-plani](steps/faz-1/08-faz-2-plani.md) | pending | |

## Latest handoff notes

### 04-crud-service — done (87d0d15)
- Has: packages/core/src/data — records.ts (`createRecordService(db, model)`, `Ctx`, `Doc`, `ListQuery`), errors.ts (`DataError`, `DATA_CODES`), uuid.ts (`uuidv7`, `isUuid`)
- Next step uses: insert/update in records.ts are where `validateRecord` and defaults plug in; `guard()` maps PG errors; `split()` rejects unknown fields
- Run: `pnpm test`
- Decision: D-025 (record service contract)
- Open: links checked only by FK (any tenant) → tenant check in 05; record_name = id until 06

### 03-migrations — done (97c7c1d)
- Has: packages/core/src/migrate — diff.ts (`diffSchemas`, `planText`, `isWidening`, `MIGRATION_CODES`), store.ts (`applyMigration`, `planMigration`, `readSnapshot`, `MigrationError`); packages/cli/src/db.ts (`specdesk db plan|apply`)
- Next step uses: `applyMigration(db, toPhysical(model))` to set up test databases; `PhysicalSchema` tables/columns for CRUD SQL
- Run: `pnpm -s specdesk db apply examples/purchasing --pglite .data/dev`
- Decision: D-024 (all-or-nothing apply, refused destructive ops, fill from default); spec `renamed_from` on objects and fields
- Open: tests share one PGlite per file and drop schemas between tests (startup ~1 s)

### 02-physical-schema — done (4a2dc0a)
- Has: packages/core/src/schema — physical.ts (`toPhysical(model): PhysicalSchema`, `pgName`, `literal`, `tableRef`), ddl.ts (`toDdl`, `createTableDdl`, `columnDdl`, `foreignKeyDdl`, `createIndexDdl`); golden packages/core/fixtures/purchasing.sql
- Next step uses: `PhysicalSchema` is plain JSON (snapshot for diff); per-object DDL helpers for migration ops
- Run: `pnpm test` ; `UPDATE_GOLDEN=1 pnpm test` rewrites goldens
- Decision: D-023 (defaults in data layer, constraints and names, currency)
- Open: child tables carry no timestamps (saved with parent); created_by/updated_by have no FK until the user object (D-021)

## Tried and dropped
- (none)
