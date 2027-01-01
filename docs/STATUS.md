# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01c-corrected-with-its-parts
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-01-faz-44-faz-sonu.md](reports/2027-01-01-faz-44-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44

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
| 44 | Work taken over halfway | done |
| 45 | What belongs together | active |

## Phase 45 — What belongs together

| Step | Status | Commit |
| --- | --- | --- |
| [01a-records-that-hang-together](steps/faz-45/01a-records-that-hang-together.md) | done | 285fa8e |
| [01b-seen-as-one](steps/faz-45/01b-seen-as-one.md) | done | aa53a3e |
| [01c-corrected-with-its-parts](steps/faz-45/01c-corrected-with-its-parts.md) | pending | |
| [02-copies-that-know-their-link](steps/faz-45/02-copies-that-know-their-link.md) | done | 5a94c49 |
| [03-whose-rows](steps/faz-45/03-whose-rows.md) | pending | |
| [04-in-their-language](steps/faz-45/04-in-their-language.md) | pending | |
| [05-moved-in-by-command](steps/faz-45/05-moved-in-by-command.md) | pending | |
| [06-release-0-3](steps/faz-45/06-release-0-3.md) | waits for the user | |
| [07-phase-45-close](steps/faz-45/07-phase-45-close.md) | pending | |

## Latest handoff notes

### 02-copies-that-know-their-link — done (5a94c49)
- What exists: `refetch: true` beside `fetch` (`fillFetched` in core/src/data/record-links.ts; the form does the same before the save), EX002 of `default: "= link.field"` says what to write, DV028 at the field that was changed (`recount` in rollups.ts).
- For the next step: a typed value stays only when it came with the link.
- Run: `npx vitest run --project node packages/core/src/data/refetch.test.ts`
- Also: the review of 01 found eight faults (one: a record with limited totals could not be deleted); all are mended in 5c9a673.

### 01b-seen-as-one — done (aa53a3e)
- What exists: `closedBy` of a form (ui/src/model/form-view.ts), `partsOf` there for the question before a delete, `belongs` in the studio's settings of a link, `closed with …` in `render --text`.
- For the next step: a form of a part loads its record (`FormData.owner`).
- Run: `npx vitest run --project ui packages/ui/src/app/belongs.test.tsx`

### 01a-records-that-hang-together — done (285fa8e)
- What exists: `belongs: true` (spec, SD063), `askOwner`, `refuseNeeded`, `partsOf` (core/src/data/record-save.ts), `reopened` (copies.ts), DA025, PE004 for a record one reads and may not write.
- For the next step: `amendValues` (spec/src/copy.ts) says what a corrected record takes over; parts are not among it yet (01c).
- Run: `npx vitest run --project node packages/core/src/data/belongs.test.ts`
- Decision: D-403.

## Tried and dropped
- (none)
