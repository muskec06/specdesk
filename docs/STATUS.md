# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-1/08-faz-2-plani
**Report counter:** 3/4 completed steps (interim report at 4; phase report at phase end)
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
| [05-field-validation](steps/faz-1/05-field-validation.md) | done | f17f2f0 |
| [06-naming-series](steps/faz-1/06-naming-series.md) | done | dff365f |
| [07-purchasing-e2e](steps/faz-1/07-purchasing-e2e.md) | done | 4e55bb9 |
| [08-faz-2-plani](steps/faz-1/08-faz-2-plani.md) | pending | |

## Latest handoff notes

### 07-purchasing-e2e — done (4e55bb9)
- Has: examples/purchasing as package `@specdesk/example-purchasing` — src/seed.ts (`seed(svc, ctx, opts)`, `loadPurchasing()`, `rng`), src/scenario.test.ts (end-to-end + 10k-row list smoke)
- Next step uses: perf baseline ~15–25 ms per 50-row page over 10k rows (PGlite, no index on sort field); seed for demo/UI later
- Run: `pnpm -s exec vitest run examples`
- Decision: D-028 (examples as workspace packages, perf smoke tests)
- Open: status changes use system writes until workflow (Phase 5); computed totals still empty

### 06-naming-series — done (dff365f)
- Has: packages/core/src/data/naming.ts (`renderName`, `seriesCounter`, `recordName`); `sd_meta.series` created by applyMigration's meta DDL
- Next step uses: full flow = `applyMigration` + `createRecordService`; record names like `PR-2026-00001`, `SUP-00001`
- Run: `pnpm test`
- Decision: D-027 (naming, counters, id fallback, title_field display only)
- Open: record renaming not supported; PGlite serializes transactions, so the concurrency test is weak (real PG behaviour relies on the row lock of ON CONFLICT)

### 05-field-validation — done (f17f2f0)
- Has: packages/core/src/data/validate.ts (`validateRecord(object, input, mode, opts)`, `ValidationError`, `VALIDATION_CODES`, `defaultValue`); records.ts `checkLinks()` (same-tenant links), insert/update take `WriteOptions { system?, now? }`
- Next step uses: insert in records.ts sets `record_name` = id today → replace with naming series inside the same transaction
- Run: `pnpm test`
- Decision: D-026 (validate-all-first, defaults, readonly/system writes, tenant links)
- Open: attachment values unchecked (Phase 8); computed fields stay empty until Phase 5

## Tried and dropped
- (none)
