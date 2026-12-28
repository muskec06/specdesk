# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 07-components-that-edit
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-28-faz-32-ara.md](reports/2026-12-28-faz-32-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31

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
| 32 | At a glance | active |
| 33 | Live values ([plan](steps/faz-33/)) | planned |

## Phase 32 — At a glance

| Step | Status | Commit |
| --- | --- | --- |
| [01-status-strip](steps/faz-32/01-status-strip.md) | done | 3338ce4 |
| [02-records-as-cards](steps/faz-32/02-records-as-cards.md) | done | 797b198 |
| [03-needs-attention](steps/faz-32/03-needs-attention.md) | done | dfe2b2d |
| [04-four-eyes](steps/faz-32/04-four-eyes.md) | done | 6bda076 |
| [05-labels-on-paper](steps/faz-32/05-labels-on-paper.md) | done | ca2bc33 |
| [06a-heat-map](steps/faz-32/06a-heat-map.md) | done | 5923a13 |
| [06b-funnel-and-scatter](steps/faz-32/06b-funnel-and-scatter.md) | done | 59f85f0 |
| [07-components-that-edit](steps/faz-32/07-components-that-edit.md) | pending | |
| [08-history-that-shows-tampering](steps/faz-32/08-history-that-shows-tampering.md) | pending | |
| [09-when-things-break](steps/faz-32/09-when-things-break.md) | pending | |
| [10-phase-32-close](steps/faz-32/10-phase-32-close.md) | pending | |

## Latest handoff notes

### faz-32/06b — done (59f85f0)

- What exists: `chart: funnel` (`steps`) and `chart: scatter` (`x`, `y`) on pages; `checkOwnShape` in spec; `_reached` and `_points` in `parseAggregate` and `records.aggregate`; `model/own-charts.ts` (`funnel`, `scatter`, `axisOf`), `app/funnel-chart.tsx`, `app/scatter-chart.tsx`; `chartTakes` in `model/page-editor.ts` (the studio offers only what a chart takes)
- For the next step: a chart block may have `group: ''` (scatter); ask `hasParts(b)` before using it
- Run: `npx vitest run packages/ui/src/node/own-charts.test.ts`
- Decision: D-321; pages only, not reports
- The list tests now wait for the bar of chosen rows (it loads by itself; the gate of 06a fell over it once)
- Open: a renamed state is not joined with its old name in the history; steps cannot be clicked; two dots at one place show the one drawn first; start bundle 231.8 of 232 KB

### faz-32/06a — done (5923a13)

- What exists: `chart: heat` on pages (`group`/`by` × `stack`, dates as `created_at:hour`) and reports (exactly two groups; `columns: 'at:hour'` when both read one date); `model/heat.ts` (`heatOf`, `heatChart`), `app/heat-chart.tsx` (`stepOf`), `checkHeat` in spec; `weekday`/`hour` (`isDatePart`) in every chart and report, `partKeys`/`partLabel`/`groupName` in `model/cross.ts`; API `_across`
- For the next step: `ChartModel.heat` + `stack.parts` (columns) + `points[].parts` (cells); `hasParts(b)` in picks.ts says which charts can be clicked; lazy chart files hang on `charts.tsx`
- Run: `npx vitest run packages/ui/src/node/heat.test.ts`
- Decision: D-320. Shades checked with the palette validator and by `tokens.test.ts`; a dark screen prints in light colours now (`@media screen` around the dark tokens)
- Demo records are no longer made in even steps (`madeAt`), so weekdays and hours differ
- Open: cells are not links; Monday is first in every language; start bundle 231.8 of 232 KB

### faz-32/05 — done (ca2bc33)

- What: `paper: {width, height}` or `sheet: {columns, rows, margin, gap}` on a print view (spec labels.ts `sheetPlaces`, VW023); ui model/label.ts (`labelLayout`, one layout for PDF and page), app/label.tsx, app/bulk-print.tsx (Print on chosen rows), node/pdf.ts (`printPdf` takes several records), `POST /<object>/_pdf {ids, view, lang, paper, first}`; studio size form; views `label` and `roll` of inventory.
- For the next step: `source.printMany`; app/save.ts hands a file to the browser; keys of `i18n.ts` may be built from templates (`period.${..}`), look for those before moving one.
- Run: `npx vitest run labels`; paper in Chromium: `node scripts/ui-codes.mjs`
- Decision: D-319 (sizes in mm, lines are cut and labels clipped, all chosen records or none).
- Open: not tried on a real label printer; no copies of one label in the screens (the API takes an id twice); the command line prints one record. 500 labels take 2.5 s.

## Tried and dropped
- (none)
