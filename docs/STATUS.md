# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-2/05-rest-server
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
| [01-platform-tables](steps/faz-2/01-platform-tables.md) | done | 2310c5d |
| [02-permissions](steps/faz-2/02-permissions.md) | done | 50d4e19 |
| [03-audit-log](steps/faz-2/03-audit-log.md) | done | 9573a8e |
| [04-query-language](steps/faz-2/04-query-language.md) | done | 8a065ab |
| [05-rest-server](steps/faz-2/05-rest-server.md) | pending | |
| [06-openapi](steps/faz-2/06-openapi.md) | pending | |
| [07-auth-endpoints](steps/faz-2/07-auth-endpoints.md) | pending | |
| [08-api-e2e](steps/faz-2/08-api-e2e.md) | pending | |
| [09-faz-3-plani](steps/faz-2/09-faz-3-plani.md) | pending | |

## Latest handoff notes

### 04-query-language — done (8a065ab)
- Has: packages/core/src/data/query.ts (`parseQuery(object, params)` → ListQuery | QueryIssue[], `formatQueryIssue`, `QUERY_CODES` QL001–QL005, `queryableFields`); records.ts `list` handles `where` + multi `sort`; `QUERY_SYNTAX` in spec summary
- Next step uses: `parseQuery(def, url.searchParams)`, `createRecordService`, `createPlatform().resolveToken`, error shapes DataError/ValidationError/QueryIssue/PlatformError (all `{target, code, message, hint}`-like)
- Run: `pnpm -s exec vitest run packages/core/src/data/query.test.ts`
- Decision: D-036; interim report docs/reports/2026-12-12-faz-2-ara.md
- Open: none

### 03-audit-log — done (9573a8e)
- Has: packages/core/src/data/audit.ts (`diffRecords`, `writeAudit`, `readAudit`); table sd_core.audit in platform/schema.ts; `RecordService.history(ctx, object, id, {limit})`
- Next step uses: `RecordService.list(ctx, object, ListQuery)` — today equality filters only; extend `ListQuery.filter` for operators
- Run: `pnpm -s exec vitest run packages/core/src/data`
- Decision: D-035 (audit content and scope)
- Open: remove() now runs in a transaction; audit has no retention (out of scope)

### 02-permissions — done (50d4e19)
- Has: packages/core/src/data/permissions.ts (`access`, `can`, `demand` → PE001); records.ts applies them (row scope `created_by = userId` for `own`); spec `Permission = {ops, only?: 'own'}` in model.ts, parsed per role in load.ts (`parsePermissions`)
- Next step uses: write paths in records.ts insert/update/remove (one tx each) for audit rows; `Ctx.userId`
- Run: `pnpm test`
- Decision: D-034 (roles combine; Ctx without roles = trusted code)
- Open: link targets are not permission-checked (only tenant, DV010)

## Tried and dropped
- (none)
