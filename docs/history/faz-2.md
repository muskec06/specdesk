# Phase 2 — handoff notes (archived)

## Phase 2 — API and authorization

| Step | Status | Commit |
| --- | --- | --- |
| [01-platform-tables](steps/faz-2/01-platform-tables.md) | done | 2310c5d |
| [02-permissions](steps/faz-2/02-permissions.md) | done | 50d4e19 |
| [03-audit-log](steps/faz-2/03-audit-log.md) | done | 9573a8e |
| [04-query-language](steps/faz-2/04-query-language.md) | done | 8a065ab |
| [05-rest-server](steps/faz-2/05-rest-server.md) | done | b71b40b |
| [06-openapi](steps/faz-2/06-openapi.md) | done | d27dcd9 |
| [07-auth-endpoints](steps/faz-2/07-auth-endpoints.md) | done | ca86f23 |
| [08-api-e2e](steps/faz-2/08-api-e2e.md) | done | b14d22a |
| [09-faz-3-plani](steps/faz-2/09-faz-3-plani.md) | done | 939d829 |

### 01-platform-tables — done (2310c5d)
- Has: packages/core/src/platform — schema.ts (`PLATFORM_DDL`, `ensurePlatformSchema`, run by applyMigration), password.ts (scrypt), service.ts (`createPlatform(db)`: createTenant/createUser/addMember/checkPassword/issueToken/resolveToken/revokeToken)
- Next step uses: `Ctx.roles` (from `resolveToken`); spec permissions map in `ObjectDef.permissions`
- Run: `pnpm test`
- Decision: within D-029 — token prefixes sds_/sdk_, session TTL 14 days, key roles ∩ member roles at use time
- Open: platform errors use PL00x codes (no catalog/explain yet)

### 02-permissions — done (50d4e19)
- Has: packages/core/src/data/permissions.ts (`access`, `can`, `demand` → PE001); records.ts applies them (row scope `created_by = userId` for `own`); spec `Permission = {ops, only?: 'own'}` in model.ts, parsed per role in load.ts (`parsePermissions`)
- Next step uses: write paths in records.ts insert/update/remove (one tx each) for audit rows; `Ctx.userId`
- Run: `pnpm test`
- Decision: D-034 (roles combine; Ctx without roles = trusted code)
- Open: link targets are not permission-checked (only tenant, DV010)

### 03-audit-log — done (9573a8e)
- Has: packages/core/src/data/audit.ts (`diffRecords`, `writeAudit`, `readAudit`); table sd_core.audit in platform/schema.ts; `RecordService.history(ctx, object, id, {limit})`
- Next step uses: `RecordService.list(ctx, object, ListQuery)` — today equality filters only; extend `ListQuery.filter` for operators
- Run: `pnpm -s exec vitest run packages/core/src/data`
- Decision: D-035 (audit content and scope)
- Open: remove() now runs in a transaction; audit has no retention (out of scope)

### 04-query-language — done (8a065ab)
- Has: packages/core/src/data/query.ts (`parseQuery(object, params)` → ListQuery | QueryIssue[], `formatQueryIssue`, `QUERY_CODES` QL001–QL005, `queryableFields`); records.ts `list` handles `where` + multi `sort`; `QUERY_SYNTAX` in spec summary
- Next step uses: `parseQuery(def, url.searchParams)`, `createRecordService`, `createPlatform().resolveToken`, error shapes DataError/ValidationError/QueryIssue/PlatformError (all `{target, code, message, hint}`-like)
- Run: `pnpm -s exec vitest run packages/core/src/data/query.test.ts`
- Decision: D-036; interim report docs/reports/2026-12-12-faz-2-ara.md
- Open: none

### 05-rest-server — done (b71b40b)
- Has: packages/server — app.ts (`createServer({db, model})`, routes under `API_PREFIX`, auth hook, `SESSION_COOKIE`), errors.ts (`toHttp`, `API_CODES` AU001/AP001–AP003/AP500, `ApiError`, `QueryError`); packages/cli/src/serve.ts (`serveCommand`)
- Next step uses: route list in app.ts; `queryableFields(def)`, `FILTER_OPS`, field types → JSON schema; error body shape `ApiIssue`
- Run: `pnpm -s exec vitest run packages/server packages/cli`
- Decision: D-037 (status codes, version/ETag, serve refuses unmigrated db)
- Open: no login yet (07) — tokens are made with createPlatform in code/tests

### 08-api-e2e — done (b14d22a)
- Has: examples/purchasing/src/api.test.ts (HTTP scenario + 100k perf; `SPECDESK_TEST_DATABASE_URL` switches to PostgreSQL); .github/workflows/nightly.yml (postgres:17 service, manual dispatch works: run 49034874259 green)
- Next step uses: perf: 100k list filter+sort via API PGlite ~28–40 ms, PostgreSQL 20 ms (seed 2–5 s); readonly status needs workflow (Phase 5)
- Run: `pnpm -s exec vitest run examples/purchasing/src/api.test.ts`
- Decision: D-040
- Open: approver cannot approve over HTTP until workflows (status is readonly) — by design

### 07-auth-endpoints — done (ca86f23)
- Has: packages/server/src/auth.ts (`authRoutes`, `LoginLimiter`, `PUBLIC_ROUTES`), errors AU002–AU005; platform service `getUser`, `findUserByEmail`, `tenantsOf`, `listKeys`, `revokeToken(id, owner?)`; packages/cli/src/admin.ts (`adminCommand`)
- Next step uses: `specdesk admin` + `specdesk serve --migrate` for a real-port e2e; `createServer({db, model, limiter})`
- Run: `pnpm -s exec vitest run packages/server packages/cli`
- Decision: D-039
- Open: limiter is per process (fine for one server; shared store later)

### 06-openapi — done (d27dcd9)
- Has: packages/server/src/openapi.ts (`toOpenApi(model)`), constants.ts (`API_PREFIX`, `SESSION_COOKIE`); route `GET /api/v1/openapi.json`; CLI `specdesk openapi <dir>`; golden packages/server/fixtures/purchasing.openapi.json
- Next step uses: add auth paths to `toOpenApi` paths (`/_auth/...`) and regenerate golden (`UPDATE_GOLDEN=1`); auth hook in app.ts must skip login
- Run: `pnpm -s exec vitest run packages/server`
- Decision: D-038
- Open: document is ~45 KB minified for 4 objects (one query param per field) — a compact agent form comes with MCP (Phase 6)

### 09-faz-3-plani — done (939d829)
- Has: docs/steps/faz-3/01..09; UI decisions D-041..D-044; Phase 2 table and notes in docs/history/faz-2.md; report docs/reports/2026-12-12-faz-2-faz-sonu.md
- Next step uses: D-041 (stack), D-005/D-006; packages layout like packages/server (package.json, tsconfig reference in root tsconfig.json, vitest include)
- Run: `python3 scripts/progress.py`
- Decision: D-041..D-044
- Open: Tailwind v4 + Vite need network for install (package registry is allowed)
