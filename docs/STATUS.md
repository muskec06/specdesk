# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-phase-42-close
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-31-faz-42-ara.md](reports/2026-12-31-faz-42-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41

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
| 42 | What the clinic missed | active |

## Phase 42 — What the clinic missed

| Step | Status | Commit |
| --- | --- | --- |
| [01-times-and-days-in-rules](steps/faz-42/01-times-and-days-in-rules.md) | done | 66596f3 |
| [02-saved-lists-that-fit](steps/faz-42/02-saved-lists-that-fit.md) | done | 19cf5e4 |
| [03-by-hand-in-a-terminal](steps/faz-42/03-by-hand-in-a-terminal.md) | done | ff69e95 |
| [04a-what-a-copy-leaves-out](steps/faz-42/04a-what-a-copy-leaves-out.md) | done | db2b7c7 |
| [04b-a-week-with-hours](steps/faz-42/04b-a-week-with-hours.md) | done | 49f4bb8 |
| [04c-a-column-for-each-person](steps/faz-42/04c-a-column-for-each-person.md) | done | ed511ec |
| [05-release-0-3](steps/faz-42/05-release-0-3.md) | waits for the user | |
| [06-phase-42-close](steps/faz-42/06-phase-42-close.md) | pending | |

## Latest handoff notes

### 04c-a-column-for-each-person — done (ed511ec)
- What exists: `group_by` of a calendar and its mode `day` (`columns`, `groupBy`, `newHref(date, group)` in ui/src/model/calendar.ts); the studio has "Columns of a day"; `render --text "/<object>/views/<view>?_mode=day&_at=<day>"` says who is free.
- `rowName` (core/src/data/audit.ts): a changed row keeps its first link or text on both sides; `lineTexts` (ui/src/model/lines.ts) says what did not change as the name.
- For the next step: 05 waits for the user, so 06 (evals, acceptance run, review, plan of phase 43) is next.
- Run: `npx vitest run --project ui packages/ui/src/app/calendar packages/ui/src/model/lines.test.ts`
- Decision: D-397, D-398.

### 04b-a-week-with-hours — done (49f4bb8)
- What exists: `clock`, `hourDay` (parts by day, lanes), `hourSpan`, `eventTime` in ui/src/model/calendar.ts; `hours()` in app/calendar.tsx; `hours 8-18` and `side by side 1/2` in the text form. A month, and a week of dates without times, are as before.
- For the next step: `hourDay(events, date)` lays out any list, so a column for a person is one more call; moving is still by days.
- Run: `npx vitest run --project ui packages/ui/src/app/calendar`
- Decision: none; an entry without an end takes half an hour.

### 04a-what-a-copy-leaves-out — done (db2b7c7)
- What exists: `copy: false` in the spec, the studio and `copyValues` (spec/src/copy.ts); the names left out come back in `left` and are said.
- The step was split: the week with hours and the names of lines in the history are 04b, with the places to look at in its file.
- Run: `npx vitest run --project node packages/spec/src/copy.test.ts`
- Decision: D-396.

## Tried and dropped
- (none)
