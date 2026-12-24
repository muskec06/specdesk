# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-room-and-leftovers
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-24-faz-22-faz-sonu.md](reports/2026-12-24-faz-22-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22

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
| 23 | Money and routine | active |

## Phase 23 — Money and routine

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-and-leftovers](steps/faz-23/01-room-and-leftovers.md) | pending | |
| [02-currencies](steps/faz-23/02-currencies.md) | pending | |
| [03-recurring-records](steps/faz-23/03-recurring-records.md) | pending | |
| [04-excel-files](steps/faz-23/04-excel-files.md) | pending | |
| [05-correct-a-closed-record](steps/faz-23/05-correct-a-closed-record.md) | pending | |
| [06-phase-23-close](steps/faz-23/06-phase-23-close.md) | pending | |

## Latest handoff notes

### faz-22/06 — done (702b4c2)

- Has: eval task `plan-time`, results after phase 22 (packages/evals/results/README.md); steps of Phase 23
- Next step uses: scripts/bundle-size.mjs (`BUDGET_KB`), app/gantt.tsx, model/tree.ts, datetime filters in core's query
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-245 (Phase 23: currencies, recurring records, Excel files, correcting closed records)
- Open: an example in the schema must look like one (a run took `timezone: Europe/Istanbul` for the app's setting); real phone, captcha, penetration test, release answers → user

### faz-22/05 — done (c0c1452)

- Has: view type `gantt` (`GanttViewDef`), ui model/gantt.ts (`loadGanttView`, `movedBar`, `saveBar`, `ganttColumns`), app/gantt.tsx (a lazy chunk), `renderGantt`; `rangeQueries`, `toEvent`, `shiftDays` shared with the calendar; example `purchase_order/deliveries`
- Next step uses: nothing of it; vitest.config.ts gives each run one temporary folder and removes it
- Run: `node scripts/ui-gantt.mjs` (moves, a refused move, 500 bars; nightly), `npx vitest run packages/ui/src/app/gantt.test.tsx`
- Decision: D-244; `specdesk schema views` may be 3080 characters now
- Open: a tablet's finger scrolls, dates change on the form there; the line does not scroll by itself while a bar is drawn past its edge; app chunk 288 of 290 KB, so the next screen needs room first

### faz-22/04 — done (ecd4d03)

- Has: view type `tree` (`TreeViewDef`; `Field.tree` set in load.ts), `checkTree` in records.ts (DV025), `ListQuery.tree` + `children`, `GET /<object>/_tree/<field>?under=`, ui model/tree.ts + app/tree.tsx, `renderTree`, example `warehouse/places`
- Next step uses: places a view type is named in: spec views.ts, model.ts, field-access.ts, codes.ts, summary.ts; ui views.ts, view-editor.ts, studio-names.ts, i18n `studio.viewType.*`, screens.tsx; cli render.ts; studio-coverage.test.ts
- Run: `npx vitest run packages/core/src/data/tree.test.ts packages/ui/src/app/tree.test.tsx` (the first also nightly on PostgreSQL)
- Decision: D-243; `specdesk schema views` may be 2990 characters now
- Open: loops made before the view was added are missing in the tree (the list has them); app chunk 282 of 290 KB, studio 77 of 80 KB

## Tried and dropped
- (none)
