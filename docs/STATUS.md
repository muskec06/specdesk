# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-13/03
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-18-faz-12-faz-sonu.md](reports/2026-12-18-faz-12-faz-sonu.md)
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
| [03a-metrics](steps/faz-13/03a-metrics.md) | pending | |
| [03b-tracing](steps/faz-13/03b-tracing.md) | pending | |
| [04-multi-process](steps/faz-13/04-multi-process.md) | pending | |
| [05-upgrade-path](steps/faz-13/05-upgrade-path.md) | pending | |
| [06-phase-13-e2e-and-plan](steps/faz-13/06-phase-13-e2e-and-plan.md) | pending | |

## Latest handoff notes

### faz-13/02-scheduled-backups — done (a88bad4)
- Has: core jobs/runner.ts `SystemJob` (option `system`, runs once, logged with tenant_id null); core backup/schedule.ts (scheduledBackup, writeBackup, pruneBackups, listBackups, backupName); cli BACKUP_DIR/BACKUP_SCHEDULE/BACKUP_KEEP + serve note; `specdesk admin backups [<dir>]`; Dockerfile/compose /backups volume; deploy docs
- Next step uses: createJobRunner (system jobs), serve.ts notes and close path; job_runs and outbox tables as metric sources
- Run: npx vitest run packages/core/src/backup/schedule.test.ts
- Decision: D-160
- Open: the Docker image with BACKUP_DIR is not tried here (no Docker in the container); a backup holds the whole database in memory per table, as admin backup always did

### faz-13/01-oidc-sign-in — done (bfd547c)
- Has: server oidc.ts (OidcClient: discovery, JWKS, verifyIdToken; oidcRoutes /_auth/oidc/start|callback; safeNext), codes AU008-AU010, /_brand `sso`/`password`; core platform.listTenants; cli OIDC_* and PASSWORD_LOGIN settings + serve note; ui login "Sign in with <name>", `?sso_error=` message, source.ssoUrl; docs/site/sign-in.md
- Next step uses: cli config.ts (SETTINGS, serveConfig) for BACKUP_DIR; core backup/ (createBackup); serve.ts job/timer wiring
- Run: npx vitest run packages/server/src/oidc.test.ts
- Decision: D-158 (Phase 13 go-ahead, backup target, Keycloak example), D-159 (OIDC design)
- Open: not tried against a real provider (only the mock); a user in several tenants lands in the first unless start gets `tenant`

### faz-12/06-phase-12-e2e-and-plan — done (11ffbf5)
- Has: evals task theme-layout (+ replay; results 2026-12-18-sonnet-subagent-theme.jsonl, 6/6); VW007 names the fix for settings beside a block kind; schema views compacted (2586, budget 2600); ui-visual CONTENT checks of the themed example; phase-end report
- Next step uses: docs/steps/faz-13/01-oidc-sign-in.md; login page (app/login.tsx), sessions (server auth)
- Run: node scripts/ui-visual.mjs; node packages/evals/dist/agent-cli.js prepare theme-layout <wd>
- Decision: D-157
- Open: Phase 13 needs the user's go-ahead and the backup target; nightly ui-visual and the Alpine component bundle are proven only by the first nightly run

## Tried and dropped
- (none)
