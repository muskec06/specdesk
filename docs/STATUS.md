# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05b-over-time-in-reports
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-27-faz-30-ara.md](reports/2026-12-27-faz-30-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29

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
| 30 | Living dashboards | active |

## Phase 30 — Living dashboards

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-at-the-start](steps/faz-30/01-room-at-the-start.md) | done | 3dff6c8 |
| [02a-filters-of-a-page](steps/faz-30/02a-filters-of-a-page.md) | done | f94b44e |
| [02b-page-filters-in-the-studio](steps/faz-30/02b-page-filters-in-the-studio.md) | done | b3ce2be |
| [03-a-click-narrows](steps/faz-30/03-a-click-narrows.md) | done | f6c7a04 |
| [04-cross-table](steps/faz-30/04-cross-table.md) | done | 30d340b |
| [05a-over-time-on-pages](steps/faz-30/05a-over-time-on-pages.md) | done | bb28035 |
| [05b-over-time-in-reports](steps/faz-30/05b-over-time-in-reports.md) | pending | |
| [06-colours-by-rule](steps/faz-30/06-colours-by-rule.md) | pending | |
| [07-phase-30-close](steps/faz-30/07-phase-30-close.md) | pending | |

## Latest handoff notes

### faz-30/05a — done (bb28035)

- What: `running: true` and `before: year` on `chart: line` (by month or quarter) and `kpi`; spec `checkOverTime`; ui `model/over-time.ts` (`stretchOf`, `yearBefore`, `periodsOf`, `runUp`, `changeOf`), `yearChart` in `model/dashboard.ts`, second line and columns in `app/charts.tsx`; two studio settings under "More".
- For the next step: reports use the helpers of `over-time.ts` and `dayRange` (`model/periods.ts`); the change of an unfinished period needs one more query, up to the same day a year before.
- Run: `npx vitest run packages/ui/src/node/over-time.test.ts` (counts by hand over a leap year, clock of Istanbul)
- Decision: D-296; the step was split, reports are 05b.
- Open: `specdesk schema views` is 4,024 characters (budget 4,030); studio bundle 98.9 of 100 KB.

### faz-30/04 — done (30d340b)

- What: `columns` of a report (spec `views.ts` checkReport); core `report.ts` (`cross: {column, rows, columns}`, `CROSS_CELLS`); ui `model/cross.ts` (`crossColumns`, 31 columns), `crossTable` in `model/report.ts`, `CrossTable` in `app/report.tsx`; studio "Across, as columns".
- For the next step: a cross table is one wide `ReportViewModel` (`columns`, `rows`, `totals`), so text, CSV, Excel and email follow; `cross.heads` and `rows[].hrefs` are for the screen only.
- Run: `pnpm specdesk render --text examples/purchasing /purchase_order/views/spend_by_month`
- Decision: D-295. Example views: purchasing `spend_by_month`, helpdesk `monthly`; the training shape is in `node/cross.test.ts` (its Excel file adds up).
- Open: averages and shares are empty under "Others"/"Earlier"; with several measures a month head scrolls away on a phone; `cn` does not merge classes, so two of one kind clash.

### faz-30/03 — done (f6c7a04)

- What: `packages/ui/src/model/picks.ts` (`pickOf`, `pickValue`, `choosePick`, `pickFilter`, `ChartPart`), followed by `page-filters.ts` (`followFilters`, `followedBlock` with `picked`); `Chart` takes `onPick`; `PickLine` in `app/page-filters.tsx`.
- For the next step: `groupFilter(field, unit, key, zone)` is in `model/periods.ts` now (records of one group key; a cell of a cross table needs two of them).
- Run: `pnpm specdesk render --text examples/purchasing "/p/overview?_pick=purchase_order.status:draft"`
- Decision: D-294. The rows under "Show data" choose too, since weekly bars on a phone are 39 px wide; the phone check knows this.
- Open: a chart grouped over a link chooses nothing; one part at a time.

## Tried and dropped
- (none)
