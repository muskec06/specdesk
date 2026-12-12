# Phase 2 — handoff notes (archived)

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
