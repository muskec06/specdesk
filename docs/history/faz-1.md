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
