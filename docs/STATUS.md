# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03c-lists-in-groups
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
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
| [03c-lists-in-groups](steps/faz-29/03c-lists-in-groups.md) | pending | |
| [04-loose-ends](steps/faz-29/04-loose-ends.md) | pending | |
| [05-phase-29-close](steps/faz-29/05-phase-29-close.md) | pending | |

## Latest handoff notes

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

### faz-29/02 — done (1150e45)

- What: `live: true` beside `fetch` (spec/copies.ts `liveCopies`, `copiesOver`, SD057); core/data/copies.ts: `fillCopies` on a save, `follow` after one, `writeCopies` in batches of 1000; the migration fills them (`recomputeOrder`: a changed formula also reaches copies and sums over it).
- Next uses: `publishMany` (live.ts) for many records changed at once; `refuseLimit` (rollups.ts).
- Run: `npx vitest run packages/core/src/data/copies.test.ts`
- Decision: D-284. 10,001 bookings follow in 1.4 s. Haiku: 2 of 3 passed, all three told name and price apart; Sonnet's training app runs without its three copy hooks.
- Open: a locked record keeps an old name in its copy (wanted); none in table rows; start bundle 262.9 of 265, studio 99.4 of 100 KB.

## Tried and dropped
- (none)
