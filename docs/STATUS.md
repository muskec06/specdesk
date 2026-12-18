# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-13/04b
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-18-faz-13-ara.md](reports/2026-12-18-faz-13-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | done |
| 13 | Production hardening | active |

## Phase 13 — Production hardening

| Step | Status | Commit |
| --- | --- | --- |
| [01-oidc-sign-in](steps/faz-13/01-oidc-sign-in.md) | done | bfd547c |
| [02-scheduled-backups](steps/faz-13/02-scheduled-backups.md) | done | a88bad4 |
| [03a-metrics](steps/faz-13/03a-metrics.md) | done | b5b624d |
| [03b-tracing](steps/faz-13/03b-tracing.md) | done | 673f972 |
| [04a-shared-state](steps/faz-13/04a-shared-state.md) | done | ae0a35b |
| [04b-replicas-example](steps/faz-13/04b-replicas-example.md) | pending | |
| [05-upgrade-path](steps/faz-13/05-upgrade-path.md) | pending | |
| [06-phase-13-e2e-and-plan](steps/faz-13/06-phase-13-e2e-and-plan.md) | pending | |

## Latest handoff notes

### faz-13/04a-shared-state — done (ae0a35b)
- Has: core platform/limits.ts (createRateStore: hit, failures, addFailure, clearFailures), tables sd_core.rate_windows + login_failures (platform schema 7, skipped by backups), migrate/store.ts MIGRATE_LOCK; server LoginLimiter/KeyRateLimiter/WriteLimiter async with an optional store (app.ts passes the shared one); multiprocess.test.ts; deploy docs "Several processes"
- Next step uses: docker-compose.yml, Dockerfile, .github/workflows/nightly.yml (docker job), /api/v1/_health, TRUST_PROXY
- Run: npx vitest run packages/server/src/multiprocess.test.ts
- Decision: D-163
- Open: concurrency is tested on PGlite (one connection); real parallel PostgreSQL connections are covered only by the CI docker job until 04b

### faz-13/03b-tracing — done (673f972)
- Has: server tracing.ts (Tracer: start/enter/end/flush/close, wrapDb; parseTraceparent), app.ts `tracer` option (request span hooks, wrapped db); cli OTEL_EXPORTER_OTLP_* / OTEL_SERVICE_NAME + one Tracer per serve process, closed on shutdown; deploy docs "Tracing"
- Next step uses: serve.ts (runner, mailer, hook loop, close path), job leases (core jobs/runner.ts), outbox leases, LoginLimiter/KeyRateLimiter (in-memory, per process)
- Run: npx vitest run packages/server/src/tracing.test.ts
- Decision: D-162
- Open: job runs and outbox sends are not traced (only requests); not tried with a real collector

### faz-13/03a-metrics — done (b5b624d)
- Has: server metrics.ts (RequestMetrics, databaseMetrics, metricsRoute; BUCKETS), app.ts `requestId` + genReqId + x-request-id header + onResponse observer; core Db.stats() (pg pool counts, PoolStats); cli METRICS / METRICS_TOKEN + serve note; deploy docs "Monitoring"
- Next step uses: createServer hooks (onRequest/onResponse, req.id), Db wrapper for query spans (core db/types.ts), serveConfig for OTEL_EXPORTER_OTLP_ENDPOINT
- Run: npx vitest run packages/server/src/metrics.test.ts
- Decision: D-161
- Open: request counters reset when the studio reloads the server (a new app instance); not scraped by a real Prometheus here

## Tried and dropped
- (none)
