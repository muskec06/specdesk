# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01b-alerts-to-live-with
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-29-faz-34-faz-sonu.md](reports/2026-12-29-faz-34-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34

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
| 35 | In real hands | active |

## Phase 35 — In real hands

| Step | Status | Commit |
| --- | --- | --- |
| [01a-limits-of-the-record](steps/faz-35/01a-limits-of-the-record.md) | done | f8e356a |
| [01b-alerts-to-live-with](steps/faz-35/01b-alerts-to-live-with.md) | pending | |
| [02-small-pictures](steps/faz-35/02-small-pictures.md) | pending | |
| [03-charts-lead-on](steps/faz-35/03-charts-lead-on.md) | pending | |
| [04-peers-on-pages](steps/faz-35/04-peers-on-pages.md) | pending | |
| [05-views-for-some](steps/faz-35/05-views-for-some.md) | pending | |
| [06-from-the-command-line](steps/faz-35/06-from-the-command-line.md) | pending | |
| [07-a-history-that-tells](steps/faz-35/07-a-history-that-tells.md) | pending | |
| [08-phase-35-close](steps/faz-35/08-phase-35-close.md) | pending | |

## Latest handoff notes

### faz-35/01a — done (f8e356a)

- What: `>field` as a limit of alerts and of a signal block's marks: spec marks.ts (`limitField`, `limitOf`), core alerts.ts (`askLimits`, `judge`), records `numbers()`, ui signal-values.ts (marks of each key); `decimals` of a decimal signal; studio limit-value.tsx (`LimitValue`, `limitFields`)
- For the next step: a rule is judged in `judge()` / `bad()` of alerts.ts, the place for values of a choice; `opened`/`due` say what is told, the place for what is muted
- Run: `npx vitest run packages/core/src/live packages/cli/src/workshop.test.ts`
- Decision: 01 is split into 01a and 01b (alerts for choices and yes/no, muting); D-344
- Open: a changed limit counts within 30 s for alerts; SG007 (`back` looks like a value) does not look at limits from a field

### faz-34/09 — done (3a3190e)

- What: core db/pglite-lock.ts (`lockFolder`, `FolderInUse`), alerts.ts (gathers past twelve notices an hour, `clear` every hour), server answers.ts (gone clients, bodies that do not come, what counts for an organisation), exports counted by size, SG007; eval `cold-rooms`; docs/steps/faz-35
- For the next step: `signalAlerts` and `signalMisfit` in spec signals.ts, `bad` in core live/alerts.ts are where a limit of the record goes in; the schema text of signals is at 1608 of 1610 characters, make room first
- Run: `npx vitest run packages/core/src/db/pglite-lock.test.ts packages/server/src/answers.test.ts`
- Decision: D-343
- Checked: gate and all cases of scripts/breaks.mjs; `serve` and `db verify` on one folder: the second is refused
- Open: notices are counted for each server process; a demo is one person for the limits; the crew of an app can open a report by its address (35/05)

### faz-34/08 — done (6a49fc5)

- What: packages/server/src/answers.ts (`Answers`: `turn`, `send`, `watch`; `holding` gives an answer in parts its weight), packages/core/src/db/time-limit.ts (`withTimeLimit`, `limitedRows`), `TimeLimitFault`; AP009, AP504; setting `QUERY_TIMEOUT`; server options `answers`, `queryTimeout`
- For the next step: nothing is missing for the close; `scripts/breaks.mjs unread slow` are the two new cases
- Run: `node scripts/breaks.mjs unread slow`
- Decision: D-342
- Checked: 150 connections, answers of 8 MB, nobody reads: +4187 MB without the limits (once the server died of it), +6 MB with them after a garbage collection; while eight are in work the memory rises by up to 530 MB for a moment
- Open: limits hold for each server process; a download paused for a minute is ended; a statement on PGlite is not stopped; what is waiting in the kernel (up to 4 MB a connection) is not counted

## Tried and dropped
- (none)
