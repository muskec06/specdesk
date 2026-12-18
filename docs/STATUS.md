# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-14/02
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-18-faz-13-faz-sonu.md](reports/2026-12-18-faz-13-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13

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
| 13 | Production hardening | done |
| 14 | Release 0.2 | active |

## Phase 14 — Release 0.2

| Step | Status | Commit |
| --- | --- | --- |
| [01-release-notes](steps/faz-14/01-release-notes.md) | done | 46e36cc |
| [02-acceptance-recheck](steps/faz-14/02-acceptance-recheck.md) | pending | |
| [03-security-pass](steps/faz-14/03-security-pass.md) | pending | |
| [04-real-services](steps/faz-14/04-real-services.md) | pending | |
| [05-release-candidate](steps/faz-14/05-release-candidate.md) | pending | |
| [06-phase-14-close](steps/faz-14/06-phase-14-close.md) | pending | |

## Latest handoff notes

### faz-14/01-release-notes — done (46e36cc)
- Has: CHANGELOG.md `## 0.2.0 — release candidate` (upgrade notes, breaking width→span, Phases 10-13, schema table); version 0.2.0 in packages/*/package.json; Dockerfile ARG VERSION + OCI labels; docs site brand shows VERSION (packages/docs build.ts); cli release.test.ts
- Next step uses: scripts/bench.mjs and ui-smoke.mjs numbers, packages/evals (Sonnet subagent runs), 0.1.0 baseline in docs/reports
- Run: npx vitest run packages/cli/src/release.test.ts
- Decision: D-168
- Open: CHANGELOG date to be set when the user approves the tag; 0.1.0 examples need only width→span (checked with this build)

### faz-13/06-phase-13-e2e-and-plan — done (5cb5056)
- Has: scripts/e2e-oidc-provider.mjs (mock OIDC: discovery, JWKS, authorize, token with PKCE, /stats), deploy/e2e/replicas.yml (OIDC_*, backup every minute), scripts/e2e-replicas.sh steps 4-5; phase-end report; docs/steps/faz-14 (Release 0.2)
- Next step uses: CHANGELOG.md (Unreleased + platform schema table), docs/history/faz-10..13, package.json versions, cli version.ts
- Run: scripts/e2e-replicas.sh (after dockerd and docker build -t specdesk:dev)
- Decision: D-167
- Open: release questions (license, GHCR/npm, docs hosting, tags) still with the user; 14/05 needs them before publishing

### faz-13/05-upgrade-path — done (64144e9)
- Has: cli db.ts `upgradeCommand`/`UPGRADE_USAGE` (`specdesk upgrade <dir> --check`, exit 1 when pending); core fixtures/release-faz8-platform-v1.sql (real pg_dump, Phase 8) + migrate/upgrade.test.ts
- Next step uses: `run(['upgrade', dir, '--check', '--pglite', p])`; deploy.md "Upgrading"; CHANGELOG platform schema table
- Run: npx vitest run packages/core/src/migrate/upgrade.test.ts packages/cli/src/db.test.ts
- Decision: D-166 (check only; apply stays db apply / serve --migrate)
- Open: no downgrades; fixture covers platform schema 1 only (later versions via ensurePlatformSchema)

## Tried and dropped
- (none)
