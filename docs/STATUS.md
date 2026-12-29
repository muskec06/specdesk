# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 07-phase-36-close
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-29-faz-36-ara.md](reports/2026-12-29-faz-36-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35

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
| 36 | The first hour | active |

## Phase 36 — The first hour

| Step | Status | Commit |
| --- | --- | --- |
| [01-a-workflow-as-drawn](steps/faz-36/01-a-workflow-as-drawn.md) | done | 90653b8 |
| [02-records-one-can-name](steps/faz-36/02-records-one-can-name.md) | done | 66f5b55 |
| [03a-beside-a-running-server](steps/faz-36/03a-beside-a-running-server.md) | done | 7d882f7 |
| [03b-live-values-on-their-record](steps/faz-36/03b-live-values-on-their-record.md) | done | cc3117e |
| [04-filters-over-a-link](steps/faz-36/04-filters-over-a-link.md) | done | 7764f21 |
| [05-a-report-on-paper](steps/faz-36/05-a-report-on-paper.md) | done | 1158b66 |
| [06-one-voice-of-many-servers](steps/faz-36/06-one-voice-of-many-servers.md) | done | ae1b27c |
| [07-phase-36-close](steps/faz-36/07-phase-36-close.md) | pending | |

## Latest handoff notes

### faz-36/06 — done (ae1b27c)

- There is: `sd_core.signal_notices` (schema 39): notices of an alert counted for all servers, in the transaction that tells (`turn` in core `live/alerts.ts`)
- There is: a signal without `of` is silenced key by key: `createSignalSilence().keys/setKeys`, table `signal_key_silence`, `GET /_silences`, `PUT /_silences/<signal>`, `useKeySilence` on figures, bars and lines, words in `render --text`
- Next step uses: nothing of it; 07 closes the phase
- Run: `npx vitest run --project node packages/core/src/live/alerts.test.ts`
- Decision: D-357. The rule of D-343 stays, so a first hour of a source gone mad has up to 23 notices (twelve at once, then one in five minutes); every later hour has twelve. Three servers on PostgreSQL told 35 in two hours, one server 35
- Open: bars silence all keys they show, one of them only by a figure or the API; a block about records says nothing of a silence, their page does

### faz-36/05 — done (1158b66)

- What exists: `reportPdf`, `reportPaper` (ui `node/report-pdf.ts`), `reportChart` (`node/report-chart.ts`, all six charts), `filterText` (`model/filter-text.ts`, also the chips of the filter bar), `drawCompany`, `drawFoot`, `companyLogo` (`node/pdf.ts`).
- For the next step: `ReportFile` of the server takes `{ format, lang, paper }`; `report_mails.format` is `xlsx` or `pdf`, platform schema 38.
- Run: `npx vitest run packages/cli/src/report-pdf.test.ts` (reads the PDF back: the same numbers as the text of the screen, in both languages); to look at one: `specdesk render examples/purchasing /purchase_order/views/spend --pdf out.pdf`
- Decision: D-356 (upright, across the page, smaller, then in parts; all filters named).
- Fixed on the way: a demo refused the Excel file of a report.
- Open: the page and the emails give A4; Letter only by the API (`paper=Letter`) and the command line.

### faz-36/04 — done (7785139, 7764f21)

- What exists: `linkFilterField` (spec `far.ts`), `parseQuery(…, over)` with the caller's objects, `overLink` in `records.ts` (lists and aggregates), `farFilterFields` (ui `model/filters.ts`) for the filter bar, `checkQuery(…, objects)` for views and blocks.
- For the next step: `parseQuery` without `objects` knows fields of the record only (reminders, offers of forms, link filters); `runReport` takes `objects` last.
- Run: `npx vitest run packages/ui/src/node/far-filter.test.ts` (each bar, cell and row against the count of its list, for three roles)
- Decision: D-355. 100,000 faults of 5,000 machines on PostgreSQL: 1–62 ms, an index on the linked field changes little.
- Fixed on the way: Add filter of a yes/no field did nothing until the choice was changed.
- Open: a filter of a page cannot name a field over a link (`on: { fault: machine.hall }`); groups over two links lead nowhere.

## Tried and dropped
- (none)
