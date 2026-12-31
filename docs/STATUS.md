# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-times-and-days-in-rules
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-31-faz-41-faz-sonu.md](reports/2026-12-31-faz-41-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41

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
| 32 | At a glance | done |
| 33 | Live values | done |
| 34 | Rounded off | done |
| 35 | In real hands | done |
| 36 | The first hour | done |
| 37 | To the last mile | done |
| 38 | Sure by itself | done |
| 39 | Told in time | done |
| 40 | Less code for the usual | done |
| 41 | To be relied on | done |
| 42 | What the clinic missed | active |

## Phase 42 — What the clinic missed

| Step | Status | Commit |
| --- | --- | --- |
| [01-times-and-days-in-rules](steps/faz-42/01-times-and-days-in-rules.md) | pending | |
| [02-saved-lists-that-fit](steps/faz-42/02-saved-lists-that-fit.md) | pending | |
| [03-by-hand-in-a-terminal](steps/faz-42/03-by-hand-in-a-terminal.md) | pending | |
| [04-a-week-with-hours](steps/faz-42/04-a-week-with-hours.md) | pending | |
| [05-release-0-3](steps/faz-42/05-release-0-3.md) | waits for the user | |
| [06-phase-42-close](steps/faz-42/06-phase-42-close.md) | pending | |

## Latest handoff notes

### 06-phase-41-close — done (ac9d99a)
- What exists: evals (`packages/evals/results`, 2026-12-31, relied on), an acceptance run with a veterinary clinic, a review of the phase (one high, three medium, one low, all mended), the plan of phase 42.
- Mended: `holders` (core/src/files/journal.ts) asks only tables there are; `keepRenames` (migrate/names.ts) notes what the spec calls renamed as done; `following` in erase.ts; `leaks` (spec/src/field-rules.ts) counts who creates; `visibleChanges` keeps to fields of the spec; `moveSaved` (migrate/saved-queries.ts); `objectHint` (cli).
- For the next step: functions of formulas are in spec/src/expr.ts, listed again in the schema text and `concepts.md`; the context of hooks is `HookContext` in core/src/hooks/types.ts and its text form for HK005.
- Run: `npx vitest run --project node packages/core/src/migrate packages/core/src/data/erase-lines.test.ts`
- Decision: D-392.
- Open: a saved list that names a field that has gone ends in an error → 42/02; 42/05 waits for the user's five answers.

### 04-smaller-parts — done (df48366)
- What exists: no source file over about 1,300 lines (only texts and the fake source of the tests are over 1,200). `core/src/data/records.ts` (3,100 → 350) is put together from `record-types`, `record-base` (tables, rights, rows, audit), `record-links`, `record-values` (worked out, rules), `record-hooks`, `record-save`, `record-steps`, `record-lists`; it is still what others import.
- `spec/src/views.ts` → `view-schemas`, `view-fields`, `view-checks`, `view-blocks`; `load.ts` → `load-fields`, `load-app`, `canonical`. Server: `openapi.ts` → `openapi-parts|objects|around|auth|platform`; the routes of `app.ts` → `routes-lists|records|work|print|imports|everyday`, each `(api, parts: AppParts)`.
- UI: `source.ts` (types) apart from `http-source.ts` and `source-people.ts`; `views.ts` → `list-view`, `form-view`; `dashboard-models`, `view-editor-paper`, `app/form-parts.tsx`.
- For the next step: a new part of a write goes to the file of what it does; parts are handed over (`createSaves(base, links, derived, hooked)`), never imported back from `records.ts`.
- Decision: D-391.
- Open: no behaviour changed, no test but its imports.

### 03-lines-that-know-their-record — done (99c3403)
- What is there: `<object>.<field>` in formulas of a line: `ExprScope.record`, `recordScope` and `Plan.reads` (spec/compute.ts), `computeRows(def, table, rows, now, record, earlier)`; `withComputed` writes lines that follow a field of the record; SD048/SD052 look through it; `data copy` (cli/data-record.ts)
- For the next step: `withComputed` (records.ts) keeps rows and record of its first pass (`Pass`); most texts of forms and dashboards moved from `i18n.ts` to `i18n-more.ts`, new ones of lazy screens go there
- Run: `npx vitest run --project node packages/core/src/data/worked-record.test.ts`
- Decision: D-390 (a line reads only what is typed or fetched)
- Tried: the order of the acceptance run of phase 40 without its hook, by hand; start bundle 238.7 of 240 KB

## Tried and dropped
- (none)
