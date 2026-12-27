# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 07-phase-30-close
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-27-faz-30-ara-2.md](reports/2026-12-27-faz-30-ara-2.md)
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
| [05b-over-time-in-reports](steps/faz-30/05b-over-time-in-reports.md) | done | c6a568d |
| [06a-marks-in-reports](steps/faz-30/06a-marks-in-reports.md) | done | aded376 |
| [06b-marks-in-lists](steps/faz-30/06b-marks-in-lists.md) | done | a774d3e |
| [07-phase-30-close](steps/faz-30/07-phase-30-close.md) | pending | |

## Latest handoff notes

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

### faz-30/05b — done (c6a568d)

- What: `{measure, label, running, before}` in reports; core `data/report-year.ts` (`reportSpan`, `yearReader`, `YEAR_ROWS`), `span` in the result; `reportColumns` and `yearGroup` in spec `over-time.ts` (moved there from ui, with `addPeriods` and `periodStart`); ui `model/report.ts` (`together`, two lines in the chart); two check boxes per measure in the studio; example `purchase_order.spend_this_year`.
- For the next step: a report column has `share` and `scale`; values as numbers are in `rows[].values`, in the order of `reportColumns`.
- Run: `npx vitest run packages/ui/src/node/report-year.test.ts`
- Decision: D-297 (three columns for `before`; the report covers this year up to today or the stretch in its filter).
- Open: on a phone the three columns scroll sideways; studio bundle 99.1 of 100 KB, so 06 has to save some or split it.

## Tried and dropped
- (none)
