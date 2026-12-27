# faz-30: handoff notes

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-at-the-start](../steps/faz-30/01-room-at-the-start.md) | done | 3dff6c8 |
| [02a-filters-of-a-page](../steps/faz-30/02a-filters-of-a-page.md) | done | f94b44e |
| [02b-page-filters-in-the-studio](../steps/faz-30/02b-page-filters-in-the-studio.md) | done | b3ce2be |
| [03-a-click-narrows](../steps/faz-30/03-a-click-narrows.md) | done | f6c7a04 |
| [04-cross-table](../steps/faz-30/04-cross-table.md) | done | 30d340b |
| [05a-over-time-on-pages](../steps/faz-30/05a-over-time-on-pages.md) | done | bb28035 |
| [05b-over-time-in-reports](../steps/faz-30/05b-over-time-in-reports.md) | done | c6a568d |
| [06a-marks-in-reports](../steps/faz-30/06a-marks-in-reports.md) | done | aded376 |
| [06b-marks-in-lists](../steps/faz-30/06b-marks-in-lists.md) | done | a774d3e |
| [07-phase-30-close](../steps/faz-30/07-phase-30-close.md) | done | c6bf779 |

## Notes

### faz-30/01 — done (3dff6c8)

- There: the start is 227.6 KB (was 259), budget 232. Parts of their own: `login`, `form`, `dashboard` (with its model), `bulk-bar`, `component-block`, and `components/select.tsx` (Radix' list, only for app components).
- For the next step: `lazyPage(load, wait)` with `.ahead()`; `aheadOf(path)` and `dailyParts()` in screens.tsx; `LoadingRows` is the outline of a waiting screen. What a page's filters need belongs into the `dashboard` part (5.5 KB of 20), not into model/views.ts, which the start loads.
- Run: `pnpm -s --filter @specdesk/ui build:app && node scripts/bundle-size.mjs`
- Decision: D-291
- Found: the studio's preview took a screen for drawn while its part was still held back by React (up to 300 ms); it now asks `partsComing()`.

### faz-30/02a — done (f94b44e)

- There: spec `page-filter.ts` (`PAGE_PERIODS`, `parsePagePeriod`, `filteredObject`), `pageFilter` in views.ts (VW018); ui `model/page-filters.ts` (`pageFilters`, `chooseFilter`, `followedBlock`), `model/periods.ts`, `app/page-filters.tsx`; `loadDashboard(…, query)`.
- For the next step: `PageDef.filters` is a list of `{name, kind, label?, on, default?, to?}`; the YAML is a map by name. 02b removes `'page.filters'` from `PLANNED` in studio-coverage.test.ts and shows the preview with the filters (its frame reads the route's query already).
- Run: `pnpm specdesk render --text examples/purchasing '/p/overview?period=last_month&supplier=@2'`
- Decision: D-292; options of a choice must be the same in every object of `on`.
- Problem: `ui-studio.mjs` failed once in the full gate (then passed 5 of 5): a name typed in the public form editor was not saved. Cause not found, see 02b. Open: one option at a time; a list of a page is asked again for every choice, nothing is kept ahead; between two days a tile has no trend.

### faz-30/02b — done (6400029)

- There: ui `model/page-filter-editor.ts` (`filterRows`, `newFilters`, `followFields`, `followOps`), `app/page-filter-editor.tsx` (`FiltersEditor`); spec `PAGE_FILTER_KINDS`, `unlikeFilter`; `PageInfo.filters`.
- Fixed: text typed in a studio box was lost when the file was read again before the box was left (the likely cause of the failure in 02a; proven by a test in studio-sync.test.tsx). `patchYaml` moves and renames a key made in the same patch.
- For the next step: `followFilters` and `followedBlock` in `model/page-filters.ts` add a choice to a block; `groupFilter` in `model/report.ts` writes one group of a chart as a filter.
- Run: `node scripts/ui-studio.mjs`
- Decision: D-293.
- Open: the start value of a record filter is written in the file only; the studio bundle is at 98.6 of 100 KB.

### faz-30/03 — done (f6c7a04)

- What: `packages/ui/src/model/picks.ts` (`pickOf`, `pickValue`, `choosePick`, `pickFilter`, `ChartPart`), followed by `page-filters.ts` (`followFilters`, `followedBlock` with `picked`); `Chart` takes `onPick`; `PickLine` in `app/page-filters.tsx`.
- For the next step: `groupFilter(field, unit, key, zone)` is in `model/periods.ts` now (records of one group key; a cell of a cross table needs two of them).
- Run: `pnpm specdesk render --text examples/purchasing "/p/overview?_pick=purchase_order.status:draft"`
- Decision: D-294. The rows under "Show data" choose too, since weekly bars on a phone are 39 px wide; the phone check knows this.
- Open: a chart grouped over a link chooses nothing; one part at a time.

### faz-30/04 — done (30d340b)

- What: `columns` of a report (spec `views.ts` checkReport); core `report.ts` (`cross: {column, rows, columns}`, `CROSS_CELLS`); ui `model/cross.ts` (`crossColumns`, 31 columns), `crossTable` in `model/report.ts`, `CrossTable` in `app/report.tsx`; studio "Across, as columns".
- For the next step: a cross table is one wide `ReportViewModel` (`columns`, `rows`, `totals`), so text, CSV, Excel and email follow; `cross.heads` and `rows[].hrefs` are for the screen only.
- Run: `pnpm specdesk render --text examples/purchasing /purchase_order/views/spend_by_month`
- Decision: D-295. Example views: purchasing `spend_by_month`, helpdesk `monthly`; the training shape is in `node/cross.test.ts` (its Excel file adds up).
- Open: averages and shares are empty under "Others"/"Earlier"; with several measures a month head scrolls away on a phone; `cn` does not merge classes, so two of one kind clash.

### faz-30/05a — done (bb28035)

- What: `running: true` and `before: year` on `chart: line` (by month or quarter) and `kpi`; spec `checkOverTime`; ui `model/over-time.ts` (`stretchOf`, `yearBefore`, `periodsOf`, `runUp`, `changeOf`), `yearChart` in `model/dashboard.ts`, second line and columns in `app/charts.tsx`; two studio settings under "More".
- For the next step: reports use the helpers of `over-time.ts` and `dayRange` (`model/periods.ts`); the change of an unfinished period needs one more query, up to the same day a year before.
- Run: `npx vitest run packages/ui/src/node/over-time.test.ts` (counts by hand over a leap year, clock of Istanbul)
- Decision: D-296; the step was split, reports are 05b.
- Open: `specdesk schema views` is 4,024 characters (budget 4,030); studio bundle 98.9 of 100 KB.

### faz-30/05b — done (c6a568d)

- What: `{measure, label, running, before}` in reports; core `data/report-year.ts` (`reportSpan`, `yearReader`, `YEAR_ROWS`), `span` in the result; `reportColumns` and `yearGroup` in spec `over-time.ts` (moved there from ui, with `addPeriods` and `periodStart`); ui `model/report.ts` (`together`, two lines in the chart); two check boxes per measure in the studio; example `purchase_order.spend_this_year`.
- For the next step: a report column has `share` and `scale`; values as numbers are in `rows[].values`, in the order of `reportColumns`.
- Run: `npx vitest run packages/ui/src/node/report-year.test.ts`
- Decision: D-297 (three columns for `before`; the report covers this year up to today or the stretch in its filter).
- Open: on a phone the three columns scroll sideways; studio bundle 99.1 of 100 KB, so 06 has to save some or split it.

### faz-30/06a — done (aded376)

- What: `marks: {danger, warning, success, bar}` on a measure; spec `marks.ts` (`parseLimit`, `markOf`, `limitClash`, `MARK_SIGNS`), VW019; ui `rows[].marks` and `columns[].bar` in `model/report.ts`, `Marked` in `app/report.tsx`, `signedCells` for text and email; Excel writer `MarkedValue`, `SheetColumn.marks|bar`; `app/report-editor.tsx` loads apart, with `MarksEditor`.
- For the next step: lists need `marks` on the view, `Cell.mark`, the `Marked` component and `MarksEditor` moved to files of their own, and `exportXlsx` in core `export.ts` to pass `MarkedValue`.
- Run: `npx vitest run packages/ui/src/node/marks.test.ts packages/spec/src/marks.test.ts`
- Decision: D-298; the step was split, lists are 06b.
- Open: marks of a measure with `before` look at the value, not at the change.

### faz-30/06b — done (a774d3e)

- What: `marks: {<number column>: {...}}` on a list view (`listMarks` in spec `views.ts`, taken out per role in `field-access.ts`); ui `model/marks.ts` (`marksFor`, `signed`), `Cell.mark`, `app/marked.tsx`, `app/marks-editor.tsx` (`MarksEditor`, `ListMarks`); Excel export with `?_view=<list view>`.
- For the next step: the evals can use `purchase_order.list`, `spend_by_month` and `spend_this_year` as examples; security review: `_view` of an export, marks per role, page filters, cross tables.
- Run: `npx vitest run packages/ui/src/node/list-marks.test.ts packages/core/src/data/export-marks.test.ts`
- Decision: D-299.
- Open: a limit is a fixed number, to compare two fields mark a computed one; a bar compares the rows of one page; `specdesk data export` has no option for the view.

### faz-30/07 — done (c6bf779)

- What: eval task `living-dashboard` with a replay (6 subagent runs in evals/results); errors for `pivot`, `thresholds`, `rules`, `compare` (`synonym` in spec issues.ts), `spec_patch` `menu.-` begins a list; security: `reportSpan` refuses far years (QL004), `PERIOD_YEARS` in page-filter.ts, year queries one after the other, `reads` in field-access.ts takes marks from roles without the object, `tieOf` and `own` for names like `constructor`.
- For the next step: 31/01 reads a database with node-postgres (`pg`, already there); types and naming rules are in `packages/spec/src/schema.ts`, the way from sheets to a spec is behind the studio's "from sheets"; local PostgreSQL 16 is in the container.
- Run: `npx vitest run packages/evals -t living`
- Decision: D-300 (bounds), D-301 (phase 31, steps in docs/steps/faz-31).
- Open: `__proto__` as a name in a map of the spec is dropped without a word; the review did not check reports over child tables or currencies together with `columns`, nor real PostgreSQL; `render` shows an empty page once a database without rows is attached.
