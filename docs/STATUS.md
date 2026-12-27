# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05-stricter-fields
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-27-faz-31-ara.md](reports/2026-12-27-faz-31-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30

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
| 31 | From what is there | active |

## Phase 31 — From what is there

| Step | Status | Commit |
| --- | --- | --- |
| [01-spec-from-a-database](steps/faz-31/01-spec-from-a-database.md) | done | 981a3d7 |
| [02-its-rows](steps/faz-31/02-its-rows.md) | done | e09f726 |
| [03-editing-in-the-list](steps/faz-31/03-editing-in-the-list.md) | done | 87f365b |
| [04-totals-under-a-list](steps/faz-31/04-totals-under-a-list.md) | done | 64687f4 |
| [05-stricter-fields](steps/faz-31/05-stricter-fields.md) | pending | |
| [06-charts-in-depth](steps/faz-31/06-charts-in-depth.md) | pending | |
| [07-notice-at-a-limit](steps/faz-31/07-notice-at-a-limit.md) | pending | |
| [08-codes-on-records](steps/faz-31/08-codes-on-records.md) | pending | |
| [09-phase-31-close](steps/faz-31/09-phase-31-close.md) | pending | |

## Latest handoff notes

### faz-31/04 — done (64687f4)

- What there is: `totals: [field]` on a list view; `_totals=a,b` in the API (`ListQuery.totals`, `ListResult.totals` / `totals_problem`, `ListGroup.totals`; `addTotals` in core records.ts asks `aggregate`, which now knows `assignedToMe` and `only`); `ui/src/app/sums.tsx` (`ListFoot`, `CardFoot`, `SumCells`), `ListViewModel.totals`, boxes in the studio (`ListTotals`), last row of the Excel file.
- For the next step: nothing of it is needed; check codes used here are VW002, VW004 and VW005.
- Run: `npx vitest run packages/ui/src/node/list-totals.test.ts packages/ui/src/app/list-totals.test.tsx`.
- Decision: D-305 (counted by the code of the reports; no rate: rows without totals; values in Excel, none in CSV).
- Also: an import leaves out a last row that says Total and holds only numbers.
- Open: each list with totals asks one more query (two with groups), not measured on very large tables; start bundle 231.3 of 232 KB, so the next screen code needs a chunk of its own.

### faz-31/03 — done (87f365b)

- What there is: `edit: true` on a list view; `ui/src/app/list-editing.tsx` (`ListEditing`, its own chunk: draws inputs into the `data-cell` cells of `list.tsx`), `ui/src/model/cells.ts` (`rowOf`, `putRow`, `sameValue`, `OwnVersions`), `ListViewModel.edit` and `rows[].fixed`, a box in the studio, `cells to edit:` in the text form.
- For the next step: the foot of the list for totals goes into the same table; `putRow` changes one row without asking the server, so totals must be asked anew when the person leaves the cells (`onHold(false)` invalidates `['list', object]`).
- Run: `node scripts/ui-cells.mjs` (also nightly), `npx vitest run packages/ui/src/app/list-editing.test.tsx`.
- Decision: D-304 (a clash only when the same field changed; rows stand still while somebody is in the cells).
- Also: a picker no longer shows the bare id of records without a number.
- Open: long texts and several choices keep the form; choices of a link in a list scrolled sideways open inside its frame; a window made as narrow as a phone closes an open cell unsaved; start bundle 230.7 of 232 KB.

### faz-31/02 — done (e09f726)

- What there is: `data import <app> --from-db <url|VARIABLE> --user <email> [--schema] [--tables] [--map a=b,t.c=f] [--dry-run]` moves the rows of an old PostgreSQL database with their links; `core/src/data/move.ts` (`moveRows`, `movedId`, `formatMove`), `WriteOptions.moved` keeps the id and the workflow state.
- For the next step: nothing of it is needed in the UI; an import entry per object stands in the list of imports.
- Run: `npx vitest run packages/core/src/data/move.test.ts packages/cli/src/scaffold-db.test.ts` (the whole of it with SPECDESK_TEST_DATABASE_URL).
- Measured: 101,677 rows on PostgreSQL 16 in 90 s with the same counts and sums, a second run 2 s and nothing written.
- Decision: D-303 (ids computed from the old keys, nothing changed or brought back by a second run).
- Open: rows that changed in the old database after the move are not updated; people of the old database are not matched to users; webhooks are queued for moved rows; records of an undone import stay in the trash, so they do not move again.

## Tried and dropped
- (none)
