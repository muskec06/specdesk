# Phase 32 — At a glance (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-status-strip](../steps/faz-32/01-status-strip.md) | done | 3338ce4 |
| [02-records-as-cards](../steps/faz-32/02-records-as-cards.md) | done | 797b198 |
| [03-needs-attention](../steps/faz-32/03-needs-attention.md) | done | dfe2b2d |
| [04-four-eyes](../steps/faz-32/04-four-eyes.md) | done | 6bda076 |
| [05-labels-on-paper](../steps/faz-32/05-labels-on-paper.md) | done | ca2bc33 |
| [06a-heat-map](../steps/faz-32/06a-heat-map.md) | done | 5923a13 |
| [06b-funnel-and-scatter](../steps/faz-32/06b-funnel-and-scatter.md) | done | 59f85f0 |
| [07-components-that-edit](../steps/faz-32/07-components-that-edit.md) | done | b135a13 |
| [08-history-that-shows-tampering](../steps/faz-32/08-history-that-shows-tampering.md) | done | 6d65d61 |
| [09-when-things-break](../steps/faz-32/09-when-things-break.md) | done | 7867ade |
| [10-phase-32-close](../steps/faz-32/10-phase-32-close.md) | done | 68ee5c0 |

## Notes

### faz-32/01 — done (1c8c3be)

- What: `strip: <select field>` on a list, block `status: { object, field?, filter }` (default: the workflow's field); `loadStrip` (ui model/status.ts), `StatusStrip` (app/status-strip.tsx), text form, studio, both examples.
- For the next step: `loadListView` puts `strip` into the view model; colors of parts are in `app/colors.ts`; the form that adds a filter and the page editor are parts of their own (start 231.3, studio 96.1 KB).
- Run: `npx vitest run status-strip packages/spec/src/strip.test.ts`
- Decision: D-315 (a filter on the field itself does not narrow the counts).
- Open: the task names emails of pages, but the platform sends only reports by email, so there was nothing to do there; a list kept without a network has no counts.

### faz-32/02 — done (3338ce4)

- What: `cards: { title, status, number, fill: { value, of }, show }` on a list; ui model/cards.ts (`withCards`, loaded when needed), app/record-tiles.tsx (`RecordTiles`), app/cards-editor.tsx, text form, `examples/training` (sessions, seats, bookings), scripts/ui-cards.mjs (nightly).
- For the next step: a list's view model has `as: 'cards' | 'table'` and `rows[].card`; `AS` (`_as`) in the address never reaches the API.
- Run: `npx vitest run cards.test record-tiles training.test`; `node scripts/ui-cards.mjs`
- Decision: D-316 (a setting of the list, not a view type; the choice is kept in the browser).
- Fixed on the way: the demo write-limit test failed when the minute turned between two writes; its clock now stands.
- Open: the start bundle has 0.1 KB left (231.9 of 232), so the next step that adds to it moves something out first.

### faz-32/03 — done (5077bdc)

- What: page block `attention: { from: [{ object, where, why, tone, sort, show } | { object, report } | { object, approvals: true }], limit }`; ui model/attention.ts (`loadAttention`), app/attention.tsx, app/attention-editor.tsx (studio), text form; on the start page of purchasing and the overview of inventory.
- For the next step: `source.work().approvals` is asked once per block; `checkAttention` in spec load.ts looks at blocks with the whole model.
- Run: `npx vitest run attention`
- Decision: D-317 (each source is of one kind and has its turn in the limit; page filters do not narrow it).
- Open: a record with two reasons has two rows and is counted twice; the start bundle has 0.2 KB left (231.8 of 232).

### faz-32/04 — done (6bda076)

- What: `not_by: [created_by, <user field>, <transition>]` on a transition (spec transitions.ts `notByRan`, `Actor.ran`, `Actor.behalf`; core audit.ts `whoRan`, DV031), `draft: [states]` on a print view (ui model/print.ts `vm.draft`, app/print.tsx `DraftMark`, node/pdf.ts `mark`), both in the studio; used by purchasing's purchase order.
- For the next step: print views are drawn by `printPdf(vm, opts)`; what repeats on each sheet of paper in the browser must be a picture (`<img>`) that is never shown on the screen.
- Run: `npx vitest run not-by print pdf`; paper in Chromium: `node scripts/ui-amend.mjs`
- Decision: D-318 (who prepared a record is read from the audit entries, stand-ins count for both people).
- Open: a user field named in `not_by` counts as it is at run time, so it protects as far as the field does; a stand-in with a role of their own is a second person. The start bundle is at its limit (232.0 of 232 KB).

### faz-32/05 — done (ca2bc33)

- What: `paper: {width, height}` or `sheet: {columns, rows, margin, gap}` on a print view (spec labels.ts `sheetPlaces`, VW023); ui model/label.ts (`labelLayout`, one layout for PDF and page), app/label.tsx, app/bulk-print.tsx (Print on chosen rows), node/pdf.ts (`printPdf` takes several records), `POST /<object>/_pdf {ids, view, lang, paper, first}`; studio size form; views `label` and `roll` of inventory.
- For the next step: `source.printMany`; app/save.ts hands a file to the browser; keys of `i18n.ts` may be built from templates (`period.${..}`), look for those before moving one.
- Run: `npx vitest run labels`; paper in Chromium: `node scripts/ui-codes.mjs`
- Decision: D-319 (sizes in mm, lines are cut and labels clipped, all chosen records or none).
- Open: not tried on a real label printer; no copies of one label in the screens (the API takes an id twice); the command line prints one record. 500 labels take 2.5 s.

### faz-32/06a — done (5923a13)

- What exists: `chart: heat` on pages (`group`/`by` × `stack`, dates as `created_at:hour`) and reports (exactly two groups; `columns: 'at:hour'` when both read one date); `model/heat.ts` (`heatOf`, `heatChart`), `app/heat-chart.tsx` (`stepOf`), `checkHeat` in spec; `weekday`/`hour` (`isDatePart`) in every chart and report, `partKeys`/`partLabel`/`groupName` in `model/cross.ts`; API `_across`
- For the next step: `ChartModel.heat` + `stack.parts` (columns) + `points[].parts` (cells); `hasParts(b)` in picks.ts says which charts can be clicked; lazy chart files hang on `charts.tsx`
- Run: `npx vitest run packages/ui/src/node/heat.test.ts`
- Decision: D-320. Shades checked with the palette validator and by `tokens.test.ts`; a dark screen prints in light colours now (`@media screen` around the dark tokens)
- Demo records are no longer made in even steps (`madeAt`), so weekdays and hours differ
- Open: cells are not links; Monday is first in every language; start bundle 231.8 of 232 KB

### faz-32/06b — done (59f85f0)

- What exists: `chart: funnel` (`steps`) and `chart: scatter` (`x`, `y`) on pages; `checkOwnShape` in spec; `_reached` and `_points` in `parseAggregate` and `records.aggregate`; `model/own-charts.ts` (`funnel`, `scatter`, `axisOf`), `app/funnel-chart.tsx`, `app/scatter-chart.tsx`; `chartTakes` in `model/page-editor.ts` (the studio offers only what a chart takes)
- For the next step: a chart block may have `group: ''` (scatter); ask `hasParts(b)` before using it
- Run: `npx vitest run packages/ui/src/node/own-charts.test.ts`
- Decision: D-321; pages only, not reports
- The list tests now wait for the bar of chosen rows (it loads by itself; the gate of 06a fell over it once)
- Open: a renamed state is not joined with its old name in the history; steps cannot be clicked; two dots at one place show the one drawn first; start bundle 231.8 of 232 KB

### faz-32/07 — done (b135a13)

- What exists: `edits` in `components/<name>.ts`, read by `editsOf` (spec `components.ts`), checked in `checkWidgets` (CM004); `widgetEdits`, `WidgetProps` in `model/components.ts`; `app/field-editor.tsx` (`FieldEditor`) on forms and record blocks; `Guarded` in `app/component-view.tsx` around every view of an app; `scaffold component --edits`; `examples/inventory/components/shelf_plan`
- For the next step: nothing of it touches the history
- Run: `npx vitest run packages/ui/src/app/field-editor.test.tsx`
- Decision: D-324; the plain field stays in list cells, bulk changes, table rows and public forms
- Also seen: a page block that throws no longer takes its page down
- Open: a component that edits in a record block has no test of its own; schema text of the views 5191 of 5195 characters

### faz-32/08 — done (6d65d61)

- What exists: core `data/audit-chain.ts` (`AUDIT_CHAIN_DDL` with `sd_core.audit_append`, `sealAudit`, `auditMisfits`, `rewriteAudit`), `sd_core.audit_heads`, platform schema 34; `tampered` on the first page of a record's `_timeline`; `specdesk db verify`; `tamperedText` in the UI
- For the next step: whoever changes rows of `sd_core.audit` in platform code goes through `rewriteAudit`; test data written by SQL needs `sealAudit(db)` afterwards
- Run: `npx vitest run packages/core/src/data/audit-chain.test.ts`
- Decision: D-325; erasing makes the chain of the record anew, one that did not fit before stays so
- Cost: 0.05 ms a save, about 3% of the smallest through the API; the upgrade takes about 15 s for 500 000 entries, `db verify` 5 s
- Open: who has all rights in the database can make every hash anew; the History panel, the `history` route and the page of people do not say it, `db verify` does; servers of the old version must be stopped before the upgrade, or their entries are reported

### faz-32/09 — done (7867ade)

- What exists: core `db/faults.ts` (`ConnectionFault`, `faultOf`, `maybeKept`), `files/journal.ts` (`withFiles`, `noteGoing`, `discard`, `sweepFiles`, job `sd:files`), server `room.ts`, `AP503`, `AP507`, `/_health` with `limited`; `scripts/breaks.mjs` with eight cases, nightly job `breaks`
- For the next step: code that writes a file beside a record goes through `withFiles`; an error of the database keeps its cause, ask `faultOf`
- Run: `node scripts/breaks.mjs [case ...]` (root or sudo, about a minute)
- Decision: D-326
- Found: one broken database connection ended the whole server, since the first release
- After the nightly on GitHub (06ed71e): a new connection a full PostgreSQL refuses has no code, only words; `databaseFull` knows them, `/_health` says `database: no room`
- Open: several disks full at once and a power cut were not tried

### faz-32/10 — done (68ee5c0)

- What: eval task `open-days` with replay and two runs, acceptance run "repair shop" (evals/results/README.md), two security reviews with their fixes, report, steps of phase 33 looked over
- For the next step: 33/01 makes room first: schema text of views 5191 of 5195, studio 98.9 of 100 KB; `LISTEN` now gives its connection back once (`listenOn` in db/pg.ts)
- Run: `npx vitest run packages/evals packages/core/src/data/not-by.test.ts packages/ui/src/node/labels.test.ts`
- Decision: D-327 (`not_by` knows who took their own name out)
- Fixed from the reviews: the sweep of files asks every app of the database; a label with a long text and a PDF of many rows held up the server; a stand-in's way round `not_by`; hook errors in imports
- Open: `draft` goes by the state only; cards do not show the picture of a linked record; an integration key counts as a second person; no `statement_timeout` for questions of the API
