# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-4/02-list-and-form-views
**Report counter:** 1/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-12 Phase 3 end](reports/2026-12-12-faz-3-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | active |
| 5 | Business logic (hooks, workflow, computed fields) | pending |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 4 — View language

| Step | Status | Commit |
| --- | --- | --- |
| [01-view-spec](steps/faz-4/01-view-spec.md) | done | b632bee |
| [02-list-and-form-views](steps/faz-4/02-list-and-form-views.md) | pending | |
| [03-saved-filters-and-bulk-actions](steps/faz-4/03-saved-filters-and-bulk-actions.md) | pending | |
| [04-kanban](steps/faz-4/04-kanban.md) | pending | |
| [05-master-detail](steps/faz-4/05-master-detail.md) | pending | |
| [06-dashboard](steps/faz-4/06-dashboard.md) | pending | |
| [07-calendar](steps/faz-4/07-calendar.md) | pending | |
| [08-custom-page](steps/faz-4/08-custom-page.md) | pending | |
| [09-views-e2e](steps/faz-4/09-views-e2e.md) | pending | |
| [10-faz-5-plani](steps/faz-4/10-faz-5-plani.md) | pending | |

## Latest handoff notes

### 01-view-spec — done (b632bee)
- Has: packages/spec/src/views.ts (`parseViews`, `objectFields`, VIEW_SCHEMAS, BLOCK_SCHEMAS, VIEW_TYPES); model.ts ViewDef (list/form/kanban/calendar/master_detail), MenuGroup, PageDef, Block; SpecModel.views/menu/pages (optional); codes VW001–VW007; `specdesk schema views` (`viewsSummary`); fixtures spec/fixtures/views, views-errors; examples/purchasing/views (purchase_order list/form/board, _app.yaml menu)
- Next step uses: `model.views` (find by object+name), FormViewDef.layout/rules, ListViewDef.columns/sort/filter/page_size, `model.menu`; views.ts in ui (`navigation`, `listView`, `formView`)
- Run: pnpm specdesk check examples/purchasing
- Decision: D-054; D-008 moved to docs/history/decisions-archive.md (60-line rule)

### 09-faz-4-plani — done (2d732ae)
- Has: docs/steps/faz-4/01..10; D-052 (view spec format), D-053 (saved filters in sd_core); Phase 3 report docs/reports/2026-12-12-faz-3-faz-sonu.md; Phase 3 table + notes in docs/history/faz-3.md
- Next step uses: spec loader (packages/spec/src/load.ts, schema.ts), canonical model + golden, schema summary (summary.ts, size limit 2200)
- Run: pnpm specdesk check examples/purchasing
- Decision: D-052, D-053

### 08-ui-e2e — done (7c81cd6)
- Has: packages/ui/src/e2e (global-setup.ts starts server on PGlite in Node; purchasing.test.tsx drives App over HTTP with a cookie jar; users.ts); vitest project `ui-e2e`; goldens pr-form, item-list, supplier-list, supplier-form; scripts/ui-smoke.mjs (`pnpm smoke:ui`) + nightly job `ui-smoke` (run 49040379545 green, screenshots artifact); styles/tokens.test.ts (AA contrast)
- Next step uses: docs/PROJECT.md Phase 4 section; this phase's notes for the report
- Run: pnpm vitest run --project ui-e2e
- Decision: D-051; light success/warning tokens darkened for AA
- Open: the interim report due at 4/4 is folded into the Phase 3 report (next step); e2e tests in purchasing.test.tsx run in order (the order test uses the request)

## Tried and dropped
- (none)
