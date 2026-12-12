# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-1/03-migrations
**Report counter:** 2/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-12 Phase 0 end](reports/2026-12-12-faz-0-faz-sonu.md)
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
| [03-migrations](steps/faz-1/03-migrations.md) | pending | |
| [04-crud-service](steps/faz-1/04-crud-service.md) | pending | |
| [05-field-validation](steps/faz-1/05-field-validation.md) | pending | |
| [06-naming-series](steps/faz-1/06-naming-series.md) | pending | |
| [07-purchasing-e2e](steps/faz-1/07-purchasing-e2e.md) | pending | |
| [08-faz-2-plani](steps/faz-1/08-faz-2-plani.md) | pending | |

## Latest handoff notes

### 02-physical-schema — done (4a2dc0a)
- Has: packages/core/src/schema — physical.ts (`toPhysical(model): PhysicalSchema`, `pgName`, `literal`, `tableRef`), ddl.ts (`toDdl`, `createTableDdl`, `columnDdl`, `foreignKeyDdl`, `createIndexDdl`); golden packages/core/fixtures/purchasing.sql
- Next step uses: `PhysicalSchema` is plain JSON (snapshot for diff); per-object DDL helpers for migration ops
- Run: `pnpm test` ; `UPDATE_GOLDEN=1 pnpm test` rewrites goldens
- Decision: D-023 (defaults in data layer, constraints and names, currency)
- Open: child tables carry no timestamps (saved with parent); created_by/updated_by have no FK until the user object (D-021)

### 01-db-adapter — done (b25bd2d)
- Has: packages/core/src/db — types.ts (`Db`, `TYPE_PARSERS`), sql.ts (`sql`, `ident`, `join`, `unsafeRaw`), pglite.ts (`createPgliteDb(dataDir?)`), pg.ts (`createPgDb(url | pool)`), testing.ts (`testDb()`)
- Next step uses: `db.exec(ddl)` for CREATE statements, `ident(schema, table)` for quoting, `testDb()` in tests
- Run: `pnpm test` (PGlite in-process, ~1 s startup per test file)
- Decision: D-022 (value types, UTC session, savepoints)
- Open: pg adapter tested with a fake pool only (no server in CI, D-011)

### 05-faz-1-plani — done (69c570d)
- Has: docs/steps/faz-1/01..08, decisions D-017..D-021, Phase 0 end report, Phase 0 history in docs/history/faz-0.md
- Next step uses: D-017 (`Db` interface, PGlite + pg adapters), D-018/D-019 (system columns, type mapping)
- Run: `python3 scripts/progress.py`
- Decision: D-017 own SQL helpers, D-018 snapshot diff migrations, D-019 type mapping, D-020 tenancy in data layer, D-021 user object in Phase 2
- Open: license (D-007) provisional; money uses one app-level currency

## Tried and dropped
- (none)
