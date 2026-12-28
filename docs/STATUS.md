# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06b-funnel-and-scatter
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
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

## Phase 32 — At a glance

| Step | Status | Commit |
| --- | --- | --- |
| [01-status-strip](steps/faz-32/01-status-strip.md) | done | 3338ce4 |
| [02-records-as-cards](steps/faz-32/02-records-as-cards.md) | done | 797b198 |
| [03-needs-attention](steps/faz-32/03-needs-attention.md) | done | dfe2b2d |
| [04-four-eyes](steps/faz-32/04-four-eyes.md) | done | 6bda076 |
| [05-labels-on-paper](steps/faz-32/05-labels-on-paper.md) | done | ca2bc33 |
| [06a-heat-map](steps/faz-32/06a-heat-map.md) | done | 5923a13 |
| [06b-funnel-and-scatter](steps/faz-32/06b-funnel-and-scatter.md) | pending | |
| [07-components-that-edit](steps/faz-32/07-components-that-edit.md) | pending | |
| [08-history-that-shows-tampering](steps/faz-32/08-history-that-shows-tampering.md) | pending | |
| [09-when-things-break](steps/faz-32/09-when-things-break.md) | pending | |
| [10-phase-32-close](steps/faz-32/10-phase-32-close.md) | pending | |

## Latest handoff notes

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

### faz-32/04 — done (6bda076)

- What: `not_by: [created_by, <user field>, <transition>]` on a transition (spec transitions.ts `notByRan`, `Actor.ran`, `Actor.behalf`; core audit.ts `whoRan`, DV031), `draft: [states]` on a print view (ui model/print.ts `vm.draft`, app/print.tsx `DraftMark`, node/pdf.ts `mark`), both in the studio; used by purchasing's purchase order.
- For the next step: print views are drawn by `printPdf(vm, opts)`; what repeats on each sheet of paper in the browser must be a picture (`<img>`) that is never shown on the screen.
- Run: `npx vitest run not-by print pdf`; paper in Chromium: `node scripts/ui-amend.mjs`
- Decision: D-318 (who prepared a record is read from the audit entries, stand-ins count for both people).
- Open: a user field named in `not_by` counts as it is at run time, so it protects as far as the field does; a stand-in with a role of their own is a second person. The start bundle is at its limit (232.0 of 232 KB).

## Tried and dropped
- (none)
