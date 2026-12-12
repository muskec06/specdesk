# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-2/09-faz-3-plani
**Report counter:** 4/4 (phase report due with 09) completed steps (interim report at 4; phase report at phase end)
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
| [07-auth-endpoints](steps/faz-2/07-auth-endpoints.md) | done | ca86f23 |
| [08-api-e2e](steps/faz-2/08-api-e2e.md) | done | b14d22a |
| [09-faz-3-plani](steps/faz-2/09-faz-3-plani.md) | pending | |

## Latest handoff notes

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

## Tried and dropped
- (none)
