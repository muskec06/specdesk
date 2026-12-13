# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-4/07-calendar
**Report counter:** 2/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 4 interim](reports/2026-12-13-faz-4-ara.md)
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
| [02-list-and-form-views](steps/faz-4/02-list-and-form-views.md) | done | 3519ba6 |
| [03-saved-filters-and-bulk-actions](steps/faz-4/03-saved-filters-and-bulk-actions.md) | done | 9a07a8f |
| [04-kanban](steps/faz-4/04-kanban.md) | done | 902be30 |
| [05-master-detail](steps/faz-4/05-master-detail.md) | done | 81153ff |
| [06-dashboard](steps/faz-4/06-dashboard.md) | done | 3b22a43 |
| [07-calendar](steps/faz-4/07-calendar.md) | pending | |
| [08-custom-page](steps/faz-4/08-custom-page.md) | pending | |
| [09-views-e2e](steps/faz-4/09-views-e2e.md) | pending | |
| [10-faz-5-plani](steps/faz-4/10-faz-5-plani.md) | pending | |

## Latest handoff notes

### 06-dashboard — done (3b22a43)
- Has: core data/aggregate.ts (parseAggregate, QL006) + records.aggregate; server `/:object/_aggregate` + OpenAPI; ui DataSource.aggregate; model/dashboard.ts (loadDashboard, periodStart/addPeriods/periodLabel); app/dashboard.tsx (DashboardPage, route `/p/:page`), app/charts.tsx (Chart); renderDashboard; CLI `/p/<page>`; nav `page:<name>` items; tokens `--sd-chart-1..8`
- Next step uses: `periodStart/addPeriods` (calendar ranges), `DataSource.aggregate`, `TAB_TYPES` in views.ts
- Run: npx vitest run --project ui packages/ui/src/app/dashboard.test.tsx
- Decision: D-059
- Open: computed fields are not stored yet (Phase 5), so money KPIs over grand_total are empty in sample data; charts not yet looked at in a real browser (09-views-e2e)

### 05-master-detail — done (81153ff)
- Has: ui model/views.ts (loadRelated, prefillOf, RelatedListModel, formView `prefill`, loadFormView fills `related`), app/master-detail.tsx (MasterDetailPage, listbox + FormPage), form.tsx RelatedLists; spec link `filter` (SD044) used by LinkPicker/pickQuery; CLI `/<object>/views/<name>/<id|@n>`; examples views/supplier.yaml (browse, related POs), views/purchase_request.yaml
- Next step uses: `objectDef/fieldOf/cell/fmtOf`, `ViewTabs`, `TAB_TYPES` in views.ts (add calendar there)
- Run: npx vitest run --project ui packages/ui/src/app/master-detail.test.tsx
- Decision: D-058 (link filter in picker only; related create via URL pre-fill)
- Open: link filters are not checked by the server on save; no `$field` references in link filters

### 04-kanban — done (902be30)
- Has: ui model/board.ts (boardQuery, boardView, loadBoardView, moveCard, BOARD_LIMIT), app/board.tsx (BoardPage: drag, keyboard lift/move/drop, rollback alert), text renderBoard; route `/<object>/views/<kanban>`; ViewTabs/FilterBar exported from list.tsx; tabs list list+kanban views
- Next step uses: `objectDef/fieldOf/cell/fmtOf` (internal exports of views.ts), `ViewTabs`, fake source ops eq/ne/in/like
- Run: npx vitest run --project ui packages/ui/src/app/board.test.tsx
- Decision: D-057 (one page of 500 cards, versioned PATCH, read-only for system fields)
- Open: interim report docs/reports/2026-12-13-faz-4-ara.md

## Tried and dropped
- (none)
