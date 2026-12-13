# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-4/04-kanban
**Report counter:** 3/4 completed steps (interim report at 4; phase report at phase end)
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
| [02-list-and-form-views](steps/faz-4/02-list-and-form-views.md) | done | 3519ba6 |
| [03-saved-filters-and-bulk-actions](steps/faz-4/03-saved-filters-and-bulk-actions.md) | done | 9a07a8f |
| [04-kanban](steps/faz-4/04-kanban.md) | pending | |
| [05-master-detail](steps/faz-4/05-master-detail.md) | pending | |
| [06-dashboard](steps/faz-4/06-dashboard.md) | pending | |
| [07-calendar](steps/faz-4/07-calendar.md) | pending | |
| [08-custom-page](steps/faz-4/08-custom-page.md) | pending | |
| [09-views-e2e](steps/faz-4/09-views-e2e.md) | pending | |
| [10-faz-5-plani](steps/faz-4/10-faz-5-plani.md) | pending | |

## Latest handoff notes

### faz-4/03-saved-filters-and-bulk-actions — done (9a07a8f)
- Has: core data/saved-filters.ts (createSavedFilters list/create/update/remove), table sd_core.saved_filters; server `/_views/filters` CRUD + OpenAPI; ui DataSource.filters/saveFilter/updateFilter/deleteFilter; app/list-tools.tsx (SavedFilters, BulkBar); model runBulk, savedKey; ListViewModel.saved/canDelete/bulk/rows[].version
- Next step uses: `ListPage` toolbar slots (view tabs, SavedFilters, BulkBar), `runBulk(source, object, rows, action)`
- Run: npx vitest run --project ui packages/ui/src/app/list-tools.test.tsx
- Decision: D-056 (sharing needs create permission; bulk = one request per row)
- Open: text render prints `saved ...` in the header and a `selection:` line; saved filters are not shown in the e2e flow yet

### faz-4/02-list-and-form-views — done (3519ba6)
- Has: ui model/views.ts (listViews, listQuery, navGroups, formView sections+rules), filters.ts (withDefaults, matches); app/list.tsx view tabs, app/form.tsx Sections (labelled sections, 1–3 column grid, tablist); route `/<object>/views/<name>`; text render sections/tabs/nav groups
- Next step uses: `listQuery(model, object, query, view)`, `findView`, `ListPage({def, view})`, `withoutViews(model)` (testing) for D-043-default tests
- Run: npx vitest run --project ui packages/ui/src/app/views.test.tsx
- Decision: D-055 (base filter, view defaults, client-side rules, "Other" section)
- Open: menu icons not in the view spec yet (no icon set chosen); non-list views on `/views/` redirect to the list until 04–07

### 01-view-spec — done (b632bee)
- Has: packages/spec/src/views.ts (`parseViews`, `objectFields`, VIEW_SCHEMAS, BLOCK_SCHEMAS, VIEW_TYPES); model.ts ViewDef (list/form/kanban/calendar/master_detail), MenuGroup, PageDef, Block; SpecModel.views/menu/pages (optional); codes VW001–VW007; `specdesk schema views` (`viewsSummary`); fixtures spec/fixtures/views, views-errors; examples/purchasing/views (purchase_order list/form/board, _app.yaml menu)
- Next step uses: `model.views` (find by object+name), FormViewDef.layout/rules, ListViewDef.columns/sort/filter/page_size, `model.menu`; views.ts in ui (`navigation`, `listView`, `formView`)
- Run: pnpm specdesk check examples/purchasing
- Decision: D-054; D-008 moved to docs/history/decisions-archive.md (60-line rule)

## Tried and dropped
- (none)
