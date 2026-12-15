# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-9/04a
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-14 Phase 8 phase end](reports/2026-12-14-faz-8-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8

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
| 9 | Productization (Docker, docs, demo, packages) | active |

## Phase 9 — Productization (Docker, docs, demo, packages)

| Step | Status | Commit |
| --- | --- | --- |
| [01-docker-image](steps/faz-9/01-docker-image.md) | done | 74967a9 |
| [02-production-config](steps/faz-9/02-production-config.md) | done | 1f8b5c1 |
| [03-backup-and-upgrade](steps/faz-9/03-backup-and-upgrade.md) | done | 713b291 |
| [04a-docs-site](steps/faz-9/04a-docs-site.md) | pending | |
| [04b-docs-reference](steps/faz-9/04b-docs-reference.md) | pending | |
| [05-live-demo](steps/faz-9/05-live-demo.md) | pending | |
| [06a-app-packages](steps/faz-9/06a-app-packages.md) | pending | |
| [06b-package-cli](steps/faz-9/06b-package-cli.md) | pending | |
| [07-performance](steps/faz-9/07-performance.md) | pending | |
| [08-phase-9-e2e](steps/faz-9/08-phase-9-e2e.md) | pending | |
| [09-release-and-hosting](steps/faz-9/09-release-and-hosting.md) | pending | |

## Latest handoff notes

### 03-backup-and-upgrade — done (713b291)
- Has: core/src/backup (backupDb, restoreDb, readBackupHeader, BACKUP_CODES BK001-005); platform/schema.ts (PLATFORM_SCHEMA_VERSION=2, sd_core.meta, checkPlatformSchema, NewerDatabaseError PL010); FileStore.list(); admin backup/restore; fixture packages/core/fixtures/platform-v1.sql
- Next step uses: docs/deploy.md (settings, operations, backup) as source for the docs site
- Run: npx vitest run packages/core/src/backup ; scripts/docker-check.sh
- Decision: D-120 (own JSON-lines format, restore only into an empty database).
- Open: backups hold all rows in memory (fine for small apps; stream per table later); self-referencing rows in one table restore in dump order.

### 02-production-config — done (1f8b5c1)
- Has: cli/src/config.ts (serveConfig, configText, redactUrl, SETTINGS), serve --print-config; server options logLevel/logStream/trustProxy/secureCookies/version; host.close(graceMs) drains; JobRunner.stop() awaits the running tick; admin init (PL009); docs/deploy.md
- Next step uses: docs/deploy.md (operations section) and the image env (HOST, FILES_DIR) for backup/upgrade docs
- Run: npx vitest run packages/server/src/production.test.ts packages/cli/src/config.test.ts ; scripts/docker-check.sh
- Decision: D-119 (flags > env > defaults; logs carry no query/body/headers).
- Open: no request id correlation with hook errors yet; LOG_LEVEL debug adds nothing beyond Fastify's own lines.

### 01-docker-image — done (74967a9)
- Has: Dockerfile (node:22-slim build → node:22-alpine runtime, pnpm deploy of the CLI + dist-app, user node), docker-compose.yml (postgres 17 + purchasing at /app, port 8080), .dockerignore, scripts/docker-check.sh, public GET /api/v1/_health (server/app.ts)
- Next step uses: env DATABASE_URL, PORT; CMD `serve /app --host 0.0.0.0 --migrate --files /data/files`
- Run: docker build -t specdesk:dev . && scripts/docker-check.sh
- Decision: D-118. Image ~330 MB on disk (node binary 124 MB), ~90 MB compressed; the < 250 MB target holds only compressed.
- Open: local builds behind the TLS proxy need `--network host --secret id=ca,src=<bundle>`; UI libraries ship with the CLI (ui package deps).

## Tried and dropped
- (none)
