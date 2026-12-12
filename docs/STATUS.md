# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-2/07-auth-endpoints
**Report counter:** 2/4 completed steps (interim report at 4; phase report at phase end)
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
| [01-platform-tables](steps/faz-2/01-platform-tables.md) | done | 2310c5d |
| [02-permissions](steps/faz-2/02-permissions.md) | done | 50d4e19 |
| [03-audit-log](steps/faz-2/03-audit-log.md) | done | 9573a8e |
| [04-query-language](steps/faz-2/04-query-language.md) | done | 8a065ab |
| [05-rest-server](steps/faz-2/05-rest-server.md) | done | b71b40b |
| [06-openapi](steps/faz-2/06-openapi.md) | done | d27dcd9 |
| [07-auth-endpoints](steps/faz-2/07-auth-endpoints.md) | pending | |
| [08-api-e2e](steps/faz-2/08-api-e2e.md) | pending | |
| [09-faz-3-plani](steps/faz-2/09-faz-3-plani.md) | pending | |

## Latest handoff notes

### 06-openapi — done (d27dcd9)
- Has: packages/server/src/openapi.ts (`toOpenApi(model)`), constants.ts (`API_PREFIX`, `SESSION_COOKIE`); route `GET /api/v1/openapi.json`; CLI `specdesk openapi <dir>`; golden packages/server/fixtures/purchasing.openapi.json
- Next step uses: add auth paths to `toOpenApi` paths (`/_auth/...`) and regenerate golden (`UPDATE_GOLDEN=1`); auth hook in app.ts must skip login
- Run: `pnpm -s exec vitest run packages/server`
- Decision: D-038
- Open: document is ~45 KB minified for 4 objects (one query param per field) — a compact agent form comes with MCP (Phase 6)

### 05-rest-server — done (b71b40b)
- Has: packages/server — app.ts (`createServer({db, model})`, routes under `API_PREFIX`, auth hook, `SESSION_COOKIE`), errors.ts (`toHttp`, `API_CODES` AU001/AP001–AP003/AP500, `ApiError`, `QueryError`); packages/cli/src/serve.ts (`serveCommand`)
- Next step uses: route list in app.ts; `queryableFields(def)`, `FILTER_OPS`, field types → JSON schema; error body shape `ApiIssue`
- Run: `pnpm -s exec vitest run packages/server packages/cli`
- Decision: D-037 (status codes, version/ETag, serve refuses unmigrated db)
- Open: no login yet (07) — tokens are made with createPlatform in code/tests

### 04-query-language — done (8a065ab)
- Has: packages/core/src/data/query.ts (`parseQuery(object, params)` → ListQuery | QueryIssue[], `formatQueryIssue`, `QUERY_CODES` QL001–QL005, `queryableFields`); records.ts `list` handles `where` + multi `sort`; `QUERY_SYNTAX` in spec summary
- Next step uses: `parseQuery(def, url.searchParams)`, `createRecordService`, `createPlatform().resolveToken`, error shapes DataError/ValidationError/QueryIssue/PlatformError (all `{target, code, message, hint}`-like)
- Run: `pnpm -s exec vitest run packages/core/src/data/query.test.ts`
- Decision: D-036; interim report docs/reports/2026-12-12-faz-2-ara.md
- Open: none

## Tried and dropped
- (none)
