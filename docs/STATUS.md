# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03-needs-attention
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-28-faz-31-faz-sonu.md](reports/2026-12-28-faz-31-faz-sonu.md)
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
| [03-needs-attention](steps/faz-32/03-needs-attention.md) | pending | |
| [04-four-eyes](steps/faz-32/04-four-eyes.md) | pending | |
| [05-labels-on-paper](steps/faz-32/05-labels-on-paper.md) | pending | |
| [06a-heat-map](steps/faz-32/06a-heat-map.md) | pending | |
| [06b-funnel-and-scatter](steps/faz-32/06b-funnel-and-scatter.md) | pending | |
| [07-components-that-edit](steps/faz-32/07-components-that-edit.md) | pending | |
| [08-history-that-shows-tampering](steps/faz-32/08-history-that-shows-tampering.md) | pending | |
| [09-when-things-break](steps/faz-32/09-when-things-break.md) | pending | |
| [10-phase-32-close](steps/faz-32/10-phase-32-close.md) | pending | |

## Latest handoff notes

### faz-32/02 — done (3338ce4)

- What: `cards: { title, status, number, fill: { value, of }, show }` on a list; ui model/cards.ts (`withCards`, loaded when needed), app/record-tiles.tsx (`RecordTiles`), app/cards-editor.tsx, text form, `examples/training` (sessions, seats, bookings), scripts/ui-cards.mjs (nightly).
- For the next step: a list's view model has `as: 'cards' | 'table'` and `rows[].card`; `AS` (`_as`) in the address never reaches the API.
- Run: `npx vitest run cards.test record-tiles training.test`; `node scripts/ui-cards.mjs`
- Decision: D-316 (a setting of the list, not a view type; the choice is kept in the browser).
- Fixed on the way: the demo write-limit test failed when the minute turned between two writes; its clock now stands.
- Open: the start bundle has 0.1 KB left (231.9 of 232), so the next step that adds to it moves something out first.

### faz-32/01 — done (1c8c3be)

- What: `strip: <select field>` on a list, block `status: { object, field?, filter }` (default: the workflow's field); `loadStrip` (ui model/status.ts), `StatusStrip` (app/status-strip.tsx), text form, studio, both examples.
- For the next step: `loadListView` puts `strip` into the view model; colors of parts are in `app/colors.ts`; the form that adds a filter and the page editor are parts of their own (start 231.3, studio 96.1 KB).
- Run: `npx vitest run status-strip packages/spec/src/strip.test.ts`
- Decision: D-315 (a filter on the field itself does not narrow the counts).
- Open: the task names emails of pages, but the platform sends only reports by email, so there was nothing to do there; a list kept without a network has no counts.

### faz-31/09 — done (01f2474)

- What: eval task `strict-stock` with replay and two runs, acceptance run "moving in" (evals/results/README.md); `--help` for every command (`HELP` in cli index.ts); fixes of the review: `unseen` in records.ts (DA014, DA016), `unique` in field-access.ts, `MEASURES` in aggregate.ts, `flow` in scaffold-sheet.ts, watches in erase.ts.
- For the next step: 32/01 needs room first: start bundle 231.7 of 232 KB, studio 99.8 of 100; schema texts 5748 of 5760 and 4436 of 4440. `table.*`, `file.*`, `filter.*` in `i18n.ts` are used by few files and can move out.
- Run: `npx vitest run packages/server/src/hidden-names.test.ts packages/evals -t "hidden|strict"`
- Decision: D-313 (what a refusal may name), D-314 (phase 32, steps in docs/steps/faz-32).
- Open: no `statement_timeout` for questions of the API; `MG013` shows two record numbers of any organisation; `agent-cli score` stops with a stack when a run never applied the database.

## Tried and dropped
- (none)
