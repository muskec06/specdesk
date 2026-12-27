# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-spec-from-a-database
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-27-faz-30-faz-sonu.md](reports/2026-12-27-faz-30-faz-sonu.md)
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
| [01-spec-from-a-database](steps/faz-31/01-spec-from-a-database.md) | pending | |
| [02-its-rows](steps/faz-31/02-its-rows.md) | pending | |
| [03-editing-in-the-list](steps/faz-31/03-editing-in-the-list.md) | pending | |
| [04-totals-under-a-list](steps/faz-31/04-totals-under-a-list.md) | pending | |
| [05-stricter-fields](steps/faz-31/05-stricter-fields.md) | pending | |
| [06-charts-in-depth](steps/faz-31/06-charts-in-depth.md) | pending | |
| [07-notice-at-a-limit](steps/faz-31/07-notice-at-a-limit.md) | pending | |
| [08-codes-on-records](steps/faz-31/08-codes-on-records.md) | pending | |
| [09-phase-31-close](steps/faz-31/09-phase-31-close.md) | pending | |

## Latest handoff notes

### faz-30/07 — done (c6bf779)

- What: eval task `living-dashboard` with a replay (6 subagent runs in evals/results); errors for `pivot`, `thresholds`, `rules`, `compare` (`synonym` in spec issues.ts), `spec_patch` `menu.-` begins a list; security: `reportSpan` refuses far years (QL004), `PERIOD_YEARS` in page-filter.ts, year queries one after the other, `reads` in field-access.ts takes marks from roles without the object, `tieOf` and `own` for names like `constructor`.
- For the next step: 31/01 reads a database with node-postgres (`pg`, already there); types and naming rules are in `packages/spec/src/schema.ts`, the way from sheets to a spec is behind the studio's "from sheets"; local PostgreSQL 16 is in the container.
- Run: `npx vitest run packages/evals -t living`
- Decision: D-300 (bounds), D-301 (phase 31, steps in docs/steps/faz-31).
- Open: `__proto__` as a name in a map of the spec is dropped without a word; the review did not check reports over child tables or currencies together with `columns`, nor real PostgreSQL; `render` shows an empty page once a database without rows is attached.

### faz-30/06b — done (a774d3e)

- What: `marks: {<number column>: {...}}` on a list view (`listMarks` in spec `views.ts`, taken out per role in `field-access.ts`); ui `model/marks.ts` (`marksFor`, `signed`), `Cell.mark`, `app/marked.tsx`, `app/marks-editor.tsx` (`MarksEditor`, `ListMarks`); Excel export with `?_view=<list view>`.
- For the next step: the evals can use `purchase_order.list`, `spend_by_month` and `spend_this_year` as examples; security review: `_view` of an export, marks per role, page filters, cross tables.
- Run: `npx vitest run packages/ui/src/node/list-marks.test.ts packages/core/src/data/export-marks.test.ts`
- Decision: D-299.
- Open: a limit is a fixed number, to compare two fields mark a computed one; a bar compares the rows of one page; `specdesk data export` has no option for the view.

### faz-30/06a — done (aded376)

- What: `marks: {danger, warning, success, bar}` on a measure; spec `marks.ts` (`parseLimit`, `markOf`, `limitClash`, `MARK_SIGNS`), VW019; ui `rows[].marks` and `columns[].bar` in `model/report.ts`, `Marked` in `app/report.tsx`, `signedCells` for text and email; Excel writer `MarkedValue`, `SheetColumn.marks|bar`; `app/report-editor.tsx` loads apart, with `MarksEditor`.
- For the next step: lists need `marks` on the view, `Cell.mark`, the `Marked` component and `MarksEditor` moved to files of their own, and `exportXlsx` in core `export.ts` to pass `MarkedValue`.
- Run: `npx vitest run packages/ui/src/node/marks.test.ts packages/spec/src/marks.test.ts`
- Decision: D-298; the step was split, lists are 06b.
- Open: marks of a measure with `before` look at the value, not at the change.

## Tried and dropped
- (none)
