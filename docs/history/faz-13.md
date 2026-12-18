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
