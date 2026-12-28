# faz-31: handoff notes

### faz-31/01 — done (981a3d7)

- What: `specdesk scaffold app|object --from-db <address|VARIABLE> [--schema] [--tables] [--dry-run]`; `readCatalogue` (core data/catalogue.ts), `objectsOf` (data/from-tables.ts: names, types, options, limits, rows of a record), `readSource` (db/read-only.ts: one read-only transaction, never tells the address), cli scaffold-db.ts.
- For the next step: `SourceField.column` and `SourceObject.table` say where a field comes from; sample database in packages/cli/fixtures/old-shop.sql (12 tables).
- Run: `npx vitest run packages/cli/src/scaffold-db.test.ts packages/core/src/data/from-tables.test.ts`
- Decision: D-302.
- Open: `created_at` of old rows is not taken over; views are not read; agents have no tool for it. `copies.test.ts` was not in the nightly on PostgreSQL as 29/05 said; it is now.

### faz-31/02 — done (e09f726)

- What there is: `data import <app> --from-db <url|VARIABLE> --user <email> [--schema] [--tables] [--map a=b,t.c=f] [--dry-run]` moves the rows of an old PostgreSQL database with their links; `core/src/data/move.ts` (`moveRows`, `movedId`, `formatMove`), `WriteOptions.moved` keeps the id and the workflow state.
- For the next step: nothing of it is needed in the UI; an import entry per object stands in the list of imports.
- Run: `npx vitest run packages/core/src/data/move.test.ts packages/cli/src/scaffold-db.test.ts` (the whole of it with SPECDESK_TEST_DATABASE_URL).
- Measured: 101,677 rows on PostgreSQL 16 in 90 s with the same counts and sums, a second run 2 s and nothing written.
- Decision: D-303 (ids computed from the old keys, nothing changed or brought back by a second run).
- Open: rows that changed in the old database after the move are not updated; people of the old database are not matched to users; webhooks are queued for moved rows; records of an undone import stay in the trash, so they do not move again.

### faz-31/03 — done (87f365b)

- What there is: `edit: true` on a list view; `ui/src/app/list-editing.tsx` (`ListEditing`, its own chunk: draws inputs into the `data-cell` cells of `list.tsx`), `ui/src/model/cells.ts` (`rowOf`, `putRow`, `sameValue`, `OwnVersions`), `ListViewModel.edit` and `rows[].fixed`, a box in the studio, `cells to edit:` in the text form.
- For the next step: the foot of the list for totals goes into the same table; `putRow` changes one row without asking the server, so totals must be asked anew when the person leaves the cells (`onHold(false)` invalidates `['list', object]`).
- Run: `node scripts/ui-cells.mjs` (also nightly), `npx vitest run packages/ui/src/app/list-editing.test.tsx`.
- Decision: D-304 (a clash only when the same field changed; rows stand still while somebody is in the cells).
- Also: a picker no longer shows the bare id of records without a number.
- Open: long texts and several choices keep the form; choices of a link in a list scrolled sideways open inside its frame; a window made as narrow as a phone closes an open cell unsaved; start bundle 230.7 of 232 KB.

### faz-31/04 — done (64687f4)

- What there is: `totals: [field]` on a list view; `_totals=a,b` in the API (`ListQuery.totals`, `ListResult.totals` / `totals_problem`, `ListGroup.totals`; `addTotals` in core records.ts asks `aggregate`, which now knows `assignedToMe` and `only`); `ui/src/app/sums.tsx` (`ListFoot`, `CardFoot`, `SumCells`), `ListViewModel.totals`, boxes in the studio (`ListTotals`), last row of the Excel file.
- For the next step: nothing of it is needed; check codes used here are VW002, VW004 and VW005.
- Run: `npx vitest run packages/ui/src/node/list-totals.test.ts packages/ui/src/app/list-totals.test.tsx`.
- Decision: D-305 (counted by the code of the reports; no rate: rows without totals; values in Excel, none in CSV).
- Also: an import leaves out a last row that says Total and holds only numbers.
- Open: each list with totals asks one more query (two with groups), not measured on very large tables; start bundle 231.3 of 232 KB, so the next screen code needs a chunk of its own.

### faz-31/05 — done (f01d872)

- What: `packages/spec/src/pattern.ts` (`parsePattern`, `fits`, `patternSample`; own matcher, reads a text once), `pattern-check.ts` (SD059, SD060); DV030 in `core/src/data/validate.ts`, DA014 at a group, `core/src/migrate/taken.ts` (`countTaken`, MG013); studio `unique-editor.tsx`; the matcher comes to the browser with a form that has a pattern (`ui/src/model/patterns.ts`).
- For the next step: nothing new to know; the spec summary has a limit of 5760 characters, the start bundle 0.3 KB and the studio 0.7 KB left.
- Run: `npx vitest run packages/spec/src/pattern.test.ts packages/core/src/data/stricter.test.ts` (with `SPECDESK_TEST_DATABASE_URL` for real writers at once)
- Decision: D-306. Candidates for Phase 32 stand in docs/PROJECT.md; 31/07 has a time, a margin and silence for its notices.
- Open: the fields table of the studio is wider than its card below 1280 px (from before); erased texts do not fit a pattern, on purpose.

### faz-31/06a — done (a5b8974)

- What: `stack` on bar and line charts of pages: `core/src/data/aggregate.ts` (`stack`, `STACK_PARTS`), the ranking in `records.ts` (`aggregate`), `ui/src/model/stacks.ts` (`folded`, `withParts`), `ui/src/app/stack-chart.tsx`; both load with a page that has such a chart.
- For the next step: `ChartModel.stack`/`points[].parts`; `useParts` in `charts.tsx` is the click and the keys of every chart; `picks.ts` holds the address (`_pick=order.order_date@month:2027-05-01`, `showsPick`). Plan for 06b: the opened period in an address key of its own, beside `_pick`; a week at the edge of a month counts only its days in that month.
- Run: `npx vitest run packages/ui/src/node/stacks.test.ts packages/core/src/data/aggregate.test.ts`
- Decision: D-307; step 06 is split into 06a and 06b
- Open: the start bundle has 0.3 KB left, so 06b goes into a part of its own; charts of reports have no stack.

### faz-31/06b — done (54f349a)

- What: `ui/src/model/picks.ts` (`openOf`, `openedPage`, `insideOf`, `around`, `chooseOpen`), `page-filters.ts` (`followFilters` takes the opened period and the chosen part and intersects their days), `Depth` in `ui/src/app/dashboard.tsx`; `ChartModel.inside`/`opened`.
- For the next step: a new chart form gets click, keys and opening from `useParts` and `ChartModel`; draw it in a file of its own like `stack-chart.tsx`.
- Run: `npx vitest run packages/ui/src/node/open-period.test.ts packages/ui/src/app/picks.test.tsx`
- Decision: D-308; step 06c (lying bars, bars side by side) is new, asked for by the user; funnel, scatter chart and components that edit are Phase 32 candidates
- Open: the start bundle has 0.2 KB left: `yearChart` in `dashboard.ts` can go into a part of its own.

### faz-31/06c — done (8329d87)

- What: `ui/src/app/lying-bars.tsx`, bars side by side in `stack-chart.tsx`, `ui/src/model/year-chart.ts` (taken out of `dashboard.ts`); `_aggregate` has `_top`, and `stack` became `_stack`.
- For the next step: nothing of it is needed; 07 is split into 07a (job and notices) and 07b (list, silence, studio).
- Run: `npx vitest run packages/ui/src/node/stacks.test.ts packages/ui/src/app/charts.test.tsx`
- Decision: D-309; the line limit of `render --text` in `render.test.ts` went from 70 to 85, as the activity page of the example has two more blocks
- Open: the start bundle has 0.1 KB left: the next code for all screens has to take something out first.
