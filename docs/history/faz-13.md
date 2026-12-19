# Phase 13 — history

Older handoff notes of Phase 13 (moved from STATUS.md).

### faz-13/01-oidc-sign-in — done (bfd547c)
- Has: server oidc.ts (OidcClient: discovery, JWKS, verifyIdToken; oidcRoutes /_auth/oidc/start|callback; safeNext), codes AU008-AU010, /_brand `sso`/`password`; core platform.listTenants; cli OIDC_* and PASSWORD_LOGIN settings + serve note; ui login "Sign in with <name>", `?sso_error=` message, source.ssoUrl; docs/site/sign-in.md
- Next step uses: cli config.ts (SETTINGS, serveConfig) for BACKUP_DIR; core backup/ (createBackup); serve.ts job/timer wiring
- Run: npx vitest run packages/server/src/oidc.test.ts
- Decision: D-158 (Phase 13 go-ahead, backup target, Keycloak example), D-159 (OIDC design)
- Open: not tried against a real provider (only the mock); a user in several tenants lands in the first unless start gets `tenant`

### faz-13/02-scheduled-backups — done (a88bad4)
- Has: core jobs/runner.ts `SystemJob` (option `system`, runs once, logged with tenant_id null); core backup/schedule.ts (scheduledBackup, writeBackup, pruneBackups, listBackups, backupName); cli BACKUP_DIR/BACKUP_SCHEDULE/BACKUP_KEEP + serve note; `specdesk admin backups [<dir>]`; Dockerfile/compose /backups volume; deploy docs
- Next step uses: createJobRunner (system jobs), serve.ts notes and close path; job_runs and outbox tables as metric sources
- Run: npx vitest run packages/core/src/backup/schedule.test.ts
- Decision: D-160
- Open: the Docker image with BACKUP_DIR is not tried here (no Docker in the container); a backup holds the whole database in memory per table, as admin backup always did

### faz-13/03a-metrics — done (b5b624d)
- Has: server metrics.ts (RequestMetrics, databaseMetrics, metricsRoute; BUCKETS), app.ts `requestId` + genReqId + x-request-id header + onResponse observer; core Db.stats() (pg pool counts, PoolStats); cli METRICS / METRICS_TOKEN + serve note; deploy docs "Monitoring"
- Next step uses: createServer hooks (onRequest/onResponse, req.id), Db wrapper for query spans (core db/types.ts), serveConfig for OTEL_EXPORTER_OTLP_ENDPOINT
- Run: npx vitest run packages/server/src/metrics.test.ts
- Decision: D-161
- Open: request counters reset when the studio reloads the server (a new app instance); not scraped by a real Prometheus here

### faz-13/03b-tracing — done (673f972)
- Has: server tracing.ts (Tracer: start/enter/end/flush/close, wrapDb; parseTraceparent), app.ts `tracer` option (request span hooks, wrapped db); cli OTEL_EXPORTER_OTLP_* / OTEL_SERVICE_NAME + one Tracer per serve process, closed on shutdown; deploy docs "Tracing"
- Next step uses: serve.ts (runner, mailer, hook loop, close path), job leases (core jobs/runner.ts), outbox leases, LoginLimiter/KeyRateLimiter (in-memory, per process)
- Run: npx vitest run packages/server/src/tracing.test.ts
- Decision: D-162
- Open: job runs and outbox sends are not traced (only requests); not tried with a real collector

### faz-13/04a-shared-state — done (ae0a35b)
- Has: core platform/limits.ts (createRateStore: hit, failures, addFailure, clearFailures), tables sd_core.rate_windows + login_failures (platform schema 7, skipped by backups), migrate/store.ts MIGRATE_LOCK; server LoginLimiter/KeyRateLimiter/WriteLimiter async with an optional store (app.ts passes the shared one); multiprocess.test.ts; deploy docs "Several processes"
- Next step uses: docker-compose.yml, Dockerfile, .github/workflows/nightly.yml (docker job), /api/v1/_health, TRUST_PROXY
- Run: npx vitest run packages/server/src/multiprocess.test.ts
- Decision: D-163
- Open: concurrency is tested on PGlite (one connection); real parallel PostgreSQL connections are covered only by the CI docker job until 04b

## Phase 13 — Production hardening

| Step | Status | Commit |
| --- | --- | --- |
| [01-oidc-sign-in](steps/faz-13/01-oidc-sign-in.md) | done | bfd547c |
| [02-scheduled-backups](steps/faz-13/02-scheduled-backups.md) | done | a88bad4 |
| [03a-metrics](steps/faz-13/03a-metrics.md) | done | b5b624d |
| [03b-tracing](steps/faz-13/03b-tracing.md) | done | 673f972 |
| [04a-shared-state](steps/faz-13/04a-shared-state.md) | done | ae0a35b |
| [04b-replicas-example](steps/faz-13/04b-replicas-example.md) | done | 3469909 |
| [05-upgrade-path](steps/faz-13/05-upgrade-path.md) | done | 64144e9 |
| [06-phase-13-e2e-and-plan](steps/faz-13/06-phase-13-e2e-and-plan.md) | done | 5cb5056 |

### faz-13/04b-replicas-example — done (1d91858, 3469909)
- Has: deploy/replicas (compose: db, specdesk-a/b via YAML anchor, Caddy with health checks and retry; Caddyfile), scripts/e2e-replicas.sh (nightly e2e job), deploy docs "Several processes", config.test guard for compose settings; fix: component build uses its own tsconfig (image), ui-smoke and e2e-integrations follow Phase 12
- Next step uses: core migrate (applyMigration, planMigration, MIGRATE_LOCK), platform schema versions (PLATFORM_SCHEMA_VERSION 7), backup/restore, docs/site/deploy.md "Backup, restore and upgrades"
- Run: dockerd & then docker build --secret id=ca,src=/root/.ccr/ca-bundle.crt -t specdesk:dev . && scripts/e2e-replicas.sh (Docker works in this container)
- Decision: D-164, D-165
- Open: the nightly run on GitHub with these fixes is not seen yet (dispatched after push)

### faz-13/05-upgrade-path — done (64144e9)
- Has: cli db.ts `upgradeCommand`/`UPGRADE_USAGE` (`specdesk upgrade <dir> --check`, exit 1 when pending); core fixtures/release-faz8-platform-v1.sql (real pg_dump, Phase 8) + migrate/upgrade.test.ts
- Next step uses: `run(['upgrade', dir, '--check', '--pglite', p])`; deploy.md "Upgrading"; CHANGELOG platform schema table
- Run: npx vitest run packages/core/src/migrate/upgrade.test.ts packages/cli/src/db.test.ts
- Decision: D-166 (check only; apply stays db apply / serve --migrate)
- Open: no downgrades; fixture covers platform schema 1 only (later versions via ensurePlatformSchema)

### faz-13/06-phase-13-e2e-and-plan — done (5cb5056)
- Has: scripts/e2e-oidc-provider.mjs (mock OIDC: discovery, JWKS, authorize, token with PKCE, /stats), deploy/e2e/replicas.yml (OIDC_*, backup every minute), scripts/e2e-replicas.sh steps 4-5; phase-end report; docs/steps/faz-14 (Release 0.2)
- Next step uses: CHANGELOG.md (Unreleased + platform schema table), docs/history/faz-10..13, package.json versions, cli version.ts
- Run: scripts/e2e-replicas.sh (after dockerd and docker build -t specdesk:dev)
- Decision: D-167
- Open: release questions (license, GHCR/npm, docs hosting, tags) still with the user; 14/05 needs them before publishing
