# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02a-chosen-columns
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-24-faz-24-faz-sonu.md](reports/2026-12-24-faz-24-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24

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
| 25 | Moving in | active |

## Phase 25 — Moving in

| Step | Status | Commit |
| --- | --- | --- |
| [01-excel-files](steps/faz-25/01-excel-files.md) | open: adding the Excel library needs the user's permission | |
| [02a-chosen-columns](steps/faz-25/02a-chosen-columns.md) | pending | |
| [02b-taking-an-import-back](steps/faz-25/02b-taking-an-import-back.md) | pending | |
| [03-app-from-a-sheet](steps/faz-25/03-app-from-a-sheet.md) | pending | |
| [04-own-organisation](steps/faz-25/04-own-organisation.md) | pending | |
| [05-send-to-outside](steps/faz-25/05-send-to-outside.md) | pending | |
| [06-phase-25-close](steps/faz-25/06-phase-25-close.md) | pending | |

## Latest handoff notes

### faz-24/06 — done (4eaa2b3)

- What exists: eval task `contract-deadline`, results after phase 24 (packages/evals/results/README.md), hint of SD013 for `currency`, steps of Phase 25.
- For the next step: the import (core data/import.ts, app/import) updates by a key and has a dry run; 25/02 adds the choice of columns and taking back.
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-258 (Phase 25, "Moving in").
- Open: Excel files (25/01) wait for the user's permission for a library used by the tests; code on `wip/04-excel-files`. Captcha, penetration test, a real phone, release answers → user.

### faz-24/05 — done (e7c0254)

- What exists: core platform/calendar-feeds.ts (`createCalendarFeeds`, table `sd_core.calendar_feeds`, schema 20, PL039/PL040), server calendar-feeds.ts (`toIcs`, `feedQueries`, `/_calendars`, public `/_calendar.ics?key=`), app/calendar-feed.tsx ("Subscribe").
- For the next step: a new public route goes into `PUBLIC_ROUTES` (auth.ts) with a limit of its own.
- Run: `npx vitest run packages/server/src/calendar-feeds.test.ts`
- Decision: D-257. What may no longer be read empties the calendar; a fault of the server is an error.
- Open: not tried with the real Google, Outlook or Apple programs.

### faz-24/04 — done (daaf4e4)

- What exists: ui model/drafts.ts (`createDrafts`, `draftsView`; own IndexedDB store), app/drafts.tsx (`/_drafts`), `useDrafts` in offline.tsx, `?_draft=` of the new form; core `insert(..., { key })` with `madeBefore`, header `Idempotency-Key`, DA020.
- For the next step: nothing needed by 24/05.
- Run: `node scripts/ui-offline.mjs` (after build and build:app)
- Decision: D-256. Without a network only new records are written, never changes to records.
- Open: attachments cannot be added to a draft; a real phone is not tried.

## Tried and dropped
- (none)
