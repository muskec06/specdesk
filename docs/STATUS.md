# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-4/06-dashboard
**Report counter:** 1/4 completed steps (interim report at 4; phase report at phase end)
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
| [06-dashboard](steps/faz-4/06-dashboard.md) | pending | |
| [07-calendar](steps/faz-4/07-calendar.md) | pending | |
| [08-custom-page](steps/faz-4/08-custom-page.md) | pending | |
| [09-views-e2e](steps/faz-4/09-views-e2e.md) | pending | |
| [10-faz-5-plani](steps/faz-4/10-faz-5-plani.md) | pending | |

## Latest handoff notes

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

### 03-saved-filters-and-bulk-actions — done (9a07a8f)
- Has: core data/saved-filters.ts (createSavedFilters list/create/update/remove), table sd_core.saved_filters; server `/_views/filters` CRUD + OpenAPI; ui DataSource.filters/saveFilter/updateFilter/deleteFilter; app/list-tools.tsx (SavedFilters, BulkBar); model runBulk, savedKey; ListViewModel.saved/canDelete/bulk/rows[].version
- Next step uses: `ListPage` toolbar slots (view tabs, SavedFilters, BulkBar), `runBulk(source, object, rows, action)`
- Run: npx vitest run --project ui packages/ui/src/app/list-tools.test.tsx
- Decision: D-056 (sharing needs create permission; bulk = one request per row)
- Open: text render prints `saved ...` in the header and a `selection:` line; saved filters are not shown in the e2e flow yet

## Tried and dropped
- (none)
