# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04-loose-ends
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-29-ara.md](reports/2026-12-25-faz-29-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28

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
| 29 | Values that stay right | active |

## Phase 29 — Values that stay right

| Step | Status | Commit |
| --- | --- | --- |
| [01a-rules-between-fields](steps/faz-29/01a-rules-between-fields.md) | done | 6e787f1 |
| [01b-rules-in-the-studio](steps/faz-29/01b-rules-in-the-studio.md) | done | bcb5b7e |
| [02-copies-that-follow](steps/faz-29/02-copies-that-follow.md) | done | 1150e45 |
| [03a-values-over-links](steps/faz-29/03a-values-over-links.md) | done | b5d483b |
| [03b-names-in-lists](steps/faz-29/03b-names-in-lists.md) | done | f893501 |
| [03c-lists-in-groups](steps/faz-29/03c-lists-in-groups.md) | done | c35b06a |
| [04-loose-ends](steps/faz-29/04-loose-ends.md) | pending | |
| [05-phase-29-close](steps/faz-29/05-phase-29-close.md) | pending | |

## Latest handoff notes

### faz-29/03c — done (c35b06a)

- What is there: list views take `group_by: status | session.course.name | -starts_at:month` (`listGroup` in spec views.ts, `parseGroupBy` in far.ts); headings with counts in table, phone cards and text form, `(continued)` over pages. A form's layout names fields over links: read-only (`farOfForm`, `loadFormFar`), new when another record is picked. The studio offers both.
- For the next step: `ListQuery.group {field, by?, desc?}`, API `_group=[-]field[:unit]`, page `groups: [{key, count, at, rows}]` (`groupedList` in core records.ts); `groupText`, `periodLabel` (now in ui model/format.ts); `ListDraft.flat` for lists without their groups.
- Run: `npx vitest run packages/ui/src/node/list-groups.test.ts`
- Decision: D-287. Ideas from PHPMaker stand in step 05 as candidates for the next phase.
- Open: a group reads and sorts all records under the filters (100 000: 0.25–0.4 s, plain list 0.02 s); a linked record the reader may not open heads its group with a short id; the start bundle is at 264.5 of 265 KB.

### faz-29/03b — done (f893501)

- What: `farRefs` for list, tree and related columns, cards and calendar `show`; `fieldAt`, `loadShown` (ui model/views.ts); `readFar` (core data/far.ts), `rowTexts` (export.ts, for the calendar address); `parseAggregate(…, objects)` for charts; emails over two links.
- For the next step: `loadShown(source, model, def, docs, names) → {rows, titles}`; `joinFar` groups in the database; report group checks in spec views.ts.
- Run: `npx vitest run packages/ui/src/node/far.test.ts packages/spec/src/far.test.ts`
- Decision: D-286. Split: lists in groups and values over links on forms are 03c. Both acceptance apps pass `check` without the copies; the one booking form only lost two fields until 03c.
- Open: `FormEditor` is lazy now (studio 96.1 of 100 KB). An open list does not refresh when a record behind a link changes, as with link titles before. `docs/DECISIONS.md` is long past its 60 lines.

### faz-29/03a — done (d3b5668)

- What: fields over links by path in report `group_by`, prints and `offer.show`: spec/far.ts (`farField`, `nearOrFar`, `fillFar`), `farRef` in views.ts, core/data/far.ts (`joinFar`), ui `withFar` (views.ts), studio `farRows` (object-editor.ts).
- Next uses: `withFar(source, model, def, docs, paths)` for list, board and calendar; `joinFar` is in `aggregate` already, only `parseAggregate` refuses a path; `farRef(s)` for the checks.
- Run: `npx vitest run packages/spec/src/far.test.ts packages/ui/src/node/far.test.ts`
- Decision: D-285. The step was split; lists, calendars, charts, emails and the two acceptance apps are 03b.
- Fixed on the way: a screen with a link to an object the reader's role may not read did not open.
- Open: studio bundle 99.8 of 100 KB: make room first in 03b. A report row grouped over a link leads to no list. Do not run scripts/progress.py beside the tests: it starts them all.

## Tried and dropped
- (none)
