# Phase 13 — history

Older handoff notes of Phase 13 (moved from STATUS.md).

### faz-13/01-oidc-sign-in — done (bfd547c)
- Has: server oidc.ts (OidcClient: discovery, JWKS, verifyIdToken; oidcRoutes /_auth/oidc/start|callback; safeNext), codes AU008-AU010, /_brand `sso`/`password`; core platform.listTenants; cli OIDC_* and PASSWORD_LOGIN settings + serve note; ui login "Sign in with <name>", `?sso_error=` message, source.ssoUrl; docs/site/sign-in.md
- Next step uses: cli config.ts (SETTINGS, serveConfig) for BACKUP_DIR; core backup/ (createBackup); serve.ts job/timer wiring
- Run: npx vitest run packages/server/src/oidc.test.ts
- Decision: D-158 (Phase 13 go-ahead, backup target, Keycloak example), D-159 (OIDC design)
- Open: not tried against a real provider (only the mock); a user in several tenants lands in the first unless start gets `tenant`
