# faz-31: handoff notes

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-spec-from-a-database](../steps/faz-31/01-spec-from-a-database.md) | done | 981a3d7 |
| [02-its-rows](../steps/faz-31/02-its-rows.md) | done | e09f726 |
| [03-editing-in-the-list](../steps/faz-31/03-editing-in-the-list.md) | done | 87f365b |
| [04-totals-under-a-list](../steps/faz-31/04-totals-under-a-list.md) | done | 64687f4 |
| [05-stricter-fields](../steps/faz-31/05-stricter-fields.md) | done | 8e2547a |
| [06a-stacked-charts](../steps/faz-31/06a-stacked-charts.md) | done | 737ec58 |
| [06b-from-a-year-to-its-months](../steps/faz-31/06b-from-a-year-to-its-months.md) | done | 54f349a |
| [06c-bars-lying-and-side-by-side](../steps/faz-31/06c-bars-lying-and-side-by-side.md) | done | 8329d87 |
| [07a-notice-at-a-limit](../steps/faz-31/07a-notice-at-a-limit.md) | done | 2b3b20a |
| [07b-open-notices](../steps/faz-31/07b-open-notices.md) | done | 28678ce |
| [08-codes-on-records](../steps/faz-31/08-codes-on-records.md) | done | 6fcdb4f |
| [09-phase-31-close](../steps/faz-31/09-phase-31-close.md) | done | 01f2474 |

## Notes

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

### faz-31/07a — done (2b3b20a)

- What: `spec/src/watch.ts` (`watchStep`), `checkWatches` in `load.ts` (VW020), `core/src/data/watches.ts` (`lookAtWatches`, job `sd:watches` every ten minutes, table `sd_core.watches`, schema 32), words in `ui/src/model/watch-notice.ts`.
- For the next step: open rows are `closed_at IS NULL AND tone IS NOT NULL`, with `opened_at`, `value` and `key` (JSON of the group keys); a row without a tone only waits for `for`. Silence needs columns of its own and a second notice when it ends.
- Run: `npx vitest run packages/cli/src/watches.test.ts packages/spec/src/watch.test.ts`
- Decision: D-310; every notice goes by email too when mail is set up, as all others do, so there is no setting for it
- Open: tiles have no marks and no `watch`; an item without any movement has no row and tells nobody; the studio keeps `watch` but has no field for it (07b).

### faz-31/07b — done (28678ce)

- What: `core/src/data/open-watches.ts` (`createOpenWatches`: `list`, `mine`, `silence`), `spec/src/watch-access.ts` (`watchBlocked`), `GET /_watches`, `PUT|DELETE /_watches/:id/silence`, `watches` in `GET /_work`; `ui/src/model/watch-texts.ts` (`watchModels`), `app/watches.tsx` (My work, report), `app/watch-editor.tsx`. Platform schema 33.
- For the next step: texts used only by screens loaded later belong in `i18n-more.ts`; those of comments, assignments, bulk edit and sending moved there, so the start bundle has 0.6 KB again (231.4 of 232). Studio 99.5 of 100.
- Run: `npx vitest run packages/server/src/watches.test.ts packages/cli/src/watches.test.ts packages/ui/src/app/watches.test.tsx`
- Decision: D-311
- Open: the value listed is that of the last look, up to ten minutes old; a silence is for one row, not a whole report

### faz-31/08 — done (6fcdb4f)

- What: `ui/src/model/code128.ts`, `codes.ts` (`recordCode`, `codeShape`, `codeSize`), `app/code-picture.tsx`, `app/code-choice.tsx` (studio), `spec/src/code-check.ts` (SD061, VW021); codes in `node/pdf.ts`; Enter of a scanner in `app/palette.tsx`; `scripts/ui-codes.mjs` (nightly) prints a label and reads it with ZXing.
- For the next step: view models carry a code as `drawn` (`.code` is that of an error); schema texts are at 5748 of 5760 and 4436 of 4440; start bundle 231.7 of 232 KB, studio 99.8 of 100.
- Run: `npx vitest run packages/ui/src/model/codes.test.ts packages/spec/src/code-check.test.ts && node scripts/ui-codes.mjs`
- Decision: D-312
- Open: no paper sizes for labels and no sheet of many labels; ZXing's own search misses about one QR code in ten at one size (its own codes too), so the check tries five sizes; not tried with a real phone or printer.

### faz-31/09 — done (01f2474)

- What: eval task `strict-stock` with replay and two runs, acceptance run "moving in" (evals/results/README.md); `--help` for every command (`HELP` in cli index.ts); fixes of the review: `unseen` in records.ts (DA014, DA016), `unique` in field-access.ts, `MEASURES` in aggregate.ts, `flow` in scaffold-sheet.ts, watches in erase.ts.
- For the next step: 32/01 needs room first: start bundle 231.7 of 232 KB, studio 99.8 of 100; schema texts 5748 of 5760 and 4436 of 4440. `table.*`, `file.*`, `filter.*` in `i18n.ts` are used by few files and can move out.
- Run: `npx vitest run packages/server/src/hidden-names.test.ts packages/evals -t "hidden|strict"`
- Decision: D-313 (what a refusal may name), D-314 (phase 32, steps in docs/steps/faz-32).
- Open: no `statement_timeout` for questions of the API; `MG013` shows two record numbers of any organisation; `agent-cli score` stops with a stack when a run never applied the database.
