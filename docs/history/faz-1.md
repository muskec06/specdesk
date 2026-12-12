# Phase 1 — archived handoff notes

### 01-db-adapter — done (b25bd2d)
- Has: packages/core/src/db — types.ts (`Db`, `TYPE_PARSERS`), sql.ts (`sql`, `ident`, `join`, `unsafeRaw`), pglite.ts (`createPgliteDb(dataDir?)`), pg.ts (`createPgDb(url | pool)`), testing.ts (`testDb()`)
- Next step uses: `db.exec(ddl)` for CREATE statements, `ident(schema, table)` for quoting, `testDb()` in tests
- Run: `pnpm test` (PGlite in-process, ~1 s startup per test file)
- Decision: D-022 (value types, UTC session, savepoints)
- Open: pg adapter tested with a fake pool only (no server in CI, D-011)
