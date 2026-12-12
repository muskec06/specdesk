# Phase 1 — archived handoff notes

### 01-db-adapter — done (b25bd2d)
- Has: packages/core/src/db — types.ts (`Db`, `TYPE_PARSERS`), sql.ts (`sql`, `ident`, `join`, `unsafeRaw`), pglite.ts (`createPgliteDb(dataDir?)`), pg.ts (`createPgDb(url | pool)`), testing.ts (`testDb()`)
- Next step uses: `db.exec(ddl)` for CREATE statements, `ident(schema, table)` for quoting, `testDb()` in tests
- Run: `pnpm test` (PGlite in-process, ~1 s startup per test file)
- Decision: D-022 (value types, UTC session, savepoints)
- Open: pg adapter tested with a fake pool only (no server in CI, D-011)

### 02-physical-schema — done (4a2dc0a)
- Has: packages/core/src/schema — physical.ts (`toPhysical(model): PhysicalSchema`, `pgName`, `literal`, `tableRef`), ddl.ts (`toDdl`, `createTableDdl`, `columnDdl`, `foreignKeyDdl`, `createIndexDdl`); golden packages/core/fixtures/purchasing.sql
- Next step uses: `PhysicalSchema` is plain JSON (snapshot for diff); per-object DDL helpers for migration ops
- Run: `pnpm test` ; `UPDATE_GOLDEN=1 pnpm test` rewrites goldens
- Decision: D-023 (defaults in data layer, constraints and names, currency)
- Open: child tables carry no timestamps (saved with parent); created_by/updated_by have no FK until the user object (D-021)

### 03-migrations — done (97c7c1d)
- Has: packages/core/src/migrate — diff.ts (`diffSchemas`, `planText`, `isWidening`, `MIGRATION_CODES`), store.ts (`applyMigration`, `planMigration`, `readSnapshot`, `MigrationError`); packages/cli/src/db.ts (`specdesk db plan|apply`)
- Next step uses: `applyMigration(db, toPhysical(model))` to set up test databases; `PhysicalSchema` tables/columns for CRUD SQL
- Run: `pnpm -s specdesk db apply examples/purchasing --pglite .data/dev`
- Decision: D-024 (all-or-nothing apply, refused destructive ops, fill from default); spec `renamed_from` on objects and fields
- Open: tests share one PGlite per file and drop schemas between tests (startup ~1 s)

### 04-crud-service — done (87d0d15)
- Has: packages/core/src/data — records.ts (`createRecordService(db, model)`, `Ctx`, `Doc`, `ListQuery`), errors.ts (`DataError`, `DATA_CODES`), uuid.ts (`uuidv7`, `isUuid`)
- Next step uses: insert/update in records.ts are where `validateRecord` and defaults plug in; `guard()` maps PG errors; `split()` rejects unknown fields
- Run: `pnpm test`
- Decision: D-025 (record service contract)
- Open: links checked only by FK (any tenant) → tenant check in 05; record_name = id until 06

### 05-field-validation — done (f17f2f0)
- Has: packages/core/src/data/validate.ts (`validateRecord(object, input, mode, opts)`, `ValidationError`, `VALIDATION_CODES`, `defaultValue`); records.ts `checkLinks()` (same-tenant links), insert/update take `WriteOptions { system?, now? }`
- Next step uses: insert in records.ts sets `record_name` = id today → replace with naming series inside the same transaction
- Run: `pnpm test`
- Decision: D-026 (validate-all-first, defaults, readonly/system writes, tenant links)
- Open: attachment values unchecked (Phase 8); computed fields stay empty until Phase 5

## Phase 1 — Data layer

| Step | Status | Commit |
| --- | --- | --- |
| [01-db-adapter](steps/faz-1/01-db-adapter.md) | done | b25bd2d |
| [02-physical-schema](steps/faz-1/02-physical-schema.md) | done | 4a2dc0a |
| [03-migrations](steps/faz-1/03-migrations.md) | done | 97c7c1d |
| [04-crud-service](steps/faz-1/04-crud-service.md) | done | 87d0d15 |
| [05-field-validation](steps/faz-1/05-field-validation.md) | done | f17f2f0 |
| [06-naming-series](steps/faz-1/06-naming-series.md) | done | dff365f |
| [07-purchasing-e2e](steps/faz-1/07-purchasing-e2e.md) | done | 4e55bb9 |
| [08-faz-2-plani](steps/faz-1/08-faz-2-plani.md) | done | 9f66485 |

### 06-naming-series — done (dff365f)
- Has: packages/core/src/data/naming.ts (`renderName`, `seriesCounter`, `recordName`); `sd_meta.series` created by applyMigration's meta DDL
- Next step uses: full flow = `applyMigration` + `createRecordService`; record names like `PR-2026-00001`, `SUP-00001`
- Run: `pnpm test`
- Decision: D-027 (naming, counters, id fallback, title_field display only)
- Open: record renaming not supported; PGlite serializes transactions, so the concurrency test is weak (real PG behaviour relies on the row lock of ON CONFLICT)

### 07-purchasing-e2e — done (4e55bb9)
- Has: examples/purchasing as package `@specdesk/example-purchasing` — src/seed.ts (`seed(svc, ctx, opts)`, `loadPurchasing()`, `rng`), src/scenario.test.ts (end-to-end + 10k-row list smoke)
- Next step uses: perf baseline ~15–25 ms per 50-row page over 10k rows (PGlite, no index on sort field); seed for demo/UI later
- Run: `pnpm -s exec vitest run examples`
- Decision: D-028 (examples as workspace packages, perf smoke tests)
- Open: status changes use system writes until workflow (Phase 5); computed totals still empty

### 08-faz-2-plani — done (9f66485)
- Has: docs/steps/faz-2/01..09, decisions D-029..D-033, Phase 1 end report, Phase 1 history in docs/history/faz-1.md
- Next step uses: D-029 (sd_core tables, scrypt, hashed opaque tokens), `Ctx` in packages/core/src/data/records.ts gets `roles`
- Run: `python3 scripts/progress.py`
- Decision: D-029 auth, D-030 permissions, D-031 query language, D-032 REST layout, D-033 no RLS yet
- Open: license (D-007) provisional
