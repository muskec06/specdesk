# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-2/01-platform-tables
**Report counter:** 0/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-12 Phase 1 end](reports/2026-12-12-faz-1-faz-sonu.md)
**Completed phases:** 0, 1

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | active |
| 3 | UI core (shell, list, form) | pending |
| 4 | View language (kanban, master-detail, dashboard, custom page) | pending |
| 5 | Business logic (hooks, workflow, computed fields) | pending |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 2 — API and authorization

| Step | Status | Commit |
| --- | --- | --- |
| [01-platform-tables](steps/faz-2/01-platform-tables.md) | pending | |
| [02-permissions](steps/faz-2/02-permissions.md) | pending | |
| [03-audit-log](steps/faz-2/03-audit-log.md) | pending | |
| [04-query-language](steps/faz-2/04-query-language.md) | pending | |
| [05-rest-server](steps/faz-2/05-rest-server.md) | pending | |
| [06-openapi](steps/faz-2/06-openapi.md) | pending | |
| [07-auth-endpoints](steps/faz-2/07-auth-endpoints.md) | pending | |
| [08-api-e2e](steps/faz-2/08-api-e2e.md) | pending | |
| [09-faz-3-plani](steps/faz-2/09-faz-3-plani.md) | pending | |

## Latest handoff notes

### 08-faz-2-plani — done (9f66485)
- Has: docs/steps/faz-2/01..09, decisions D-029..D-033, Phase 1 end report, Phase 1 history in docs/history/faz-1.md
- Next step uses: D-029 (sd_core tables, scrypt, hashed opaque tokens), `Ctx` in packages/core/src/data/records.ts gets `roles`
- Run: `python3 scripts/progress.py`
- Decision: D-029 auth, D-030 permissions, D-031 query language, D-032 REST layout, D-033 no RLS yet
- Open: license (D-007) provisional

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

## Tried and dropped
- (none)
