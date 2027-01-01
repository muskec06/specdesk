# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-said-to-whoever-types
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-01-faz-43-faz-sonu.md](reports/2027-01-01-faz-43-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43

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
| 27 | Ready for 0.3 | done |
| 28 | Fewer hooks | done |
| 29 | Values that stay right | done |
| 30 | Living dashboards | done |
| 31 | From what is there | done |
| 32 | At a glance | done |
| 33 | Live values | done |
| 34 | Rounded off | done |
| 35 | In real hands | done |
| 36 | The first hour | done |
| 37 | To the last mile | done |
| 38 | Sure by itself | done |
| 39 | Told in time | done |
| 40 | Less code for the usual | done |
| 41 | To be relied on | done |
| 42 | What the clinic missed | done |
| 43 | Moving in and moving on | done |
| 44 | Work taken over halfway | active |

## Phase 44 — Work taken over halfway

| Step | Status | Commit |
| --- | --- | --- |
| [01-said-to-whoever-types](steps/faz-44/01-said-to-whoever-types.md) | pending | |
| [02-work-under-way](steps/faz-44/02-work-under-way.md) | pending | |
| [03-columns-for-some](steps/faz-44/03-columns-for-some.md) | pending | |
| [04-seen-before-it-goes](steps/faz-44/04-seen-before-it-goes.md) | pending | |
| [05-release-0-3](steps/faz-44/05-release-0-3.md) | waits for the user | |
| [06-phase-44-close](steps/faz-44/06-phase-44-close.md) | pending | |

## Latest handoff notes

### 05-phase-43-close — done (655fb42)
- What exists: evals (`packages/evals/results`, 2027-01-01), an acceptance run with a building contractor, a review of the phase (one high, four medium, three low, all mended), the plan of phase 44.
- Mended: `1.250` typed in `data` was read as 1.25, an email preview came in the wrong language, `db plan` did not count what is lost; a test that knew only 2026.
- For the next step: what the contractor missed is phase 44; `check` refuses roles on a column of a table until 44/03.
- Run: `npx vitest run --project node packages/cli/src/data-saved.test.ts packages/core/src/data/import*.test.ts`
- Decision: D-399 to D-401 are in the archive and the digest.
- Open: 44/05 waits for the user's five answers.

### 03b-saved-from-the-command-line — done (28350cb)
- What exists: `specdesk data saved <dir> ["/<object>?<filter>"] --user <email>` (cli/src/data-saved.ts): saved lists, report emails, calendar addresses; each checked with the rights of that person.
- For the next step: `ofView` there makes report emails; the window of the screens is ui/src/app/report-mail.tsx.
- Run: `npx vitest run --project node packages/cli/src/data-saved.test.ts`

### 03a-after-moving-in — done (8076a1f)
- What exists: reminders and emails of records whose day had passed when they came (imports, late entry), `admin outbox` with automatic emails that wait to be written, the language of an email from a field of the record.
- For the next step: what waits is asked in core/src/notify; `admin outbox --show <id>` prints one email as it reads.
- Run: `npx vitest run --project node packages/core/src/notify`
- Decision: D-400, D-401 and the archive (the start of the screens may take 250 KB).

## Tried and dropped
- (none)
