# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02-rules-from-afar (05 waits for the user)
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-01-faz-45-faz-sonu.md](reports/2027-01-01-faz-45-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45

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
| 45 | What belongs together | done |
| 46 | Nothing taken for what it is not | active |

## Phase 46 — Nothing taken for what it is not

| Step | Status | Commit |
| --- | --- | --- |
| [01-what-was-replaced](steps/faz-46/01-what-was-replaced.md) | done | 6aaab68 |
| [02-rules-from-afar](steps/faz-46/02-rules-from-afar.md) | pending | |
| [03-nothing-left-out-in-silence](steps/faz-46/03-nothing-left-out-in-silence.md) | pending | |
| [04-words-at-the-limit](steps/faz-46/04-words-at-the-limit.md) | pending | |
| [05-release-0-3](steps/faz-46/05-release-0-3.md) | waits for the user | |
| [06-phase-46-close](steps/faz-46/06-phase-46-close.md) | pending | |

## Latest handoff notes

### 01-what-was-replaced — done (6aaab68)
- What exists: `currentParts` (spec/src/filter.ts) in `listQuery` and related lists, `REPLACED_COLUMN` (core/src/data/export.ts), `_current=true` at the corrected object as well.
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/corrected-parts.test.ts`
- Open: `data export` of parts holds those of replaced records unless `_current=true` is said; the docs say so.

### 07-phase-45-close — done (7fcf6a1)
- What exists: `copyParts` copies rows as they stand (core/src/data/record-save.ts), `COPY_OF` (audit.ts), `checkCopies` (spec/src/load-fields.ts, SD063), `data restore` (cli/src/data-record.ts); evals and the acceptance run in packages/evals/results/README.md.
- For the next step: `partOfCurrent` (record-base.ts) is where a part of a replaced record is left out (`_current`).
- Run: `npx vitest run --project node packages/core/src/data/corrected-parts.test.ts`
- Decision: D-406.
- Open: a correction is made at today's prices when its price is `live`; nobody asked for another way yet.

### 05-moved-in-by-command — done (6e598da)
- What exists: `data imports|undo` (cli/src/data-imports.ts), `data remove` (data-record.ts), `sameWord` and whole numbers in groups (core/src/data/import.ts), `ID_COLUMN` (export.ts), `passedToday` (ui/src/app/report-mail.tsx).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/cli/src/data-record.test.ts`
- Open: a CSV amount like `1.250` stays a question, as it may be 1.25; only whole numbers are taken with groups.

## Tried and dropped
- (none)
