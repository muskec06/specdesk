# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02-speed-at-size
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-26-faz-sonu.md](reports/2026-12-25-faz-26-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26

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
| 14 | Release 0.2 | done |
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | done |
| 26 | Safe and private | done |
| 27 | Ready for 0.3 | active |

## Phase 27 — Ready for 0.3

| Step | Status | Commit |
| --- | --- | --- |
| [01-upgrade-with-data](steps/faz-27/01-upgrade-with-data.md) | done | 4cefa60 |
| [02-speed-at-size](steps/faz-27/02-speed-at-size.md) | pending | |
| [03-docs-and-api](steps/faz-27/03-docs-and-api.md) | pending | |
| [04-security-and-access](steps/faz-27/04-security-and-access.md) | pending | |
| [05-acceptance](steps/faz-27/05-acceptance.md) | pending | |
| [06-phase-27-close](steps/faz-27/06-phase-27-close.md) | pending | |

## Latest handoff notes

### faz-27/01 — done (4cefa60)

- What exists: scripts/release-fixture.mjs (database and backup written by a built release), core fixtures `release-0.2.0.sql`/`.sdbackup`, migrate/upgrade-data.test.ts (each value of each row before and after), `restoreDb` through temporary files (400 000 rows: 195 MB instead of 825 MB), PL010 as a message in every command.
- For the next step: `node scripts/release-fixture.mjs <checkout> <out dir> <version>` with DATABASE_URL and pg_dump on PATH makes the fixture of a later release; add it to `RELEASES` in the test.
- Run: `npx vitest run packages/core/src/migrate/upgrade-data.test.ts`
- Decision: the way back is the backup of before (tried with 0.2.0, in deploy.md).
- Open: 0.1.0 is covered by `scripts/e2e-release.sh` only; the file of one organisation did not exist in 0.2.0.

### faz-26/06 — done (4ac7e2f)

- What exists: security review of the phase (6 findings: 5 fixed in 05b, 1 in the docs), eval task `personal-keeping` with results, phase report, steps of Phase 27.
- For the next step: `packages/core/src/migrate/upgrade.test.ts` is the model of an upgrade test with a real old database.
- Run: `node packages/evals/dist/agent-cli.js prepare personal-keeping <dir>`
- Decision: D-274 (Phase 27, "Ready for 0.3").
- Open: a real authenticator app, Excel, mail provider, captcha, outside penetration test, release decisions (docs/RELEASE.md) → user.

### faz-26/05b — done (4ac7e2f)

- What exists: core backup/take-outs.ts (`createTakeOuts`, `takeOutsJob`; table `sd_core.take_outs`, schema 29), `FileStore.putStream/getStream`, server take-outs.ts (`/_admin/take-out…`), ui app/take-out.tsx; server confirm.ts (`needConfirmed`: AU018 on routes that give access, `/_auth/confirm`), ui app/confirm.tsx (the HTTP source asks and sends the request again).
- For the next step: a new route that gives somebody access belongs into `CONFIRMED` in server/confirm.ts.
- Run: `npx vitest run packages/server/src/take-outs.test.ts packages/server/src/confirm.test.ts`; `node scripts/ui-second-step.mjs`
- Decision: D-272, D-273. The second came from the security review planned for step 06, done here.
- Open: with PGlite others wait while the file is made.

## Tried and dropped
- (none)
