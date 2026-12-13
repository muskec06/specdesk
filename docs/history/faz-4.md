# Phase 4 — handoff notes (archived)

## Phase 4 — View language

| Step | Status | Commit |
| --- | --- | --- |
| [01-view-spec](../steps/faz-4/01-view-spec.md) | done | b632bee |
| [02-list-and-form-views](../steps/faz-4/02-list-and-form-views.md) | done | 3519ba6 |
| [03-saved-filters-and-bulk-actions](../steps/faz-4/03-saved-filters-and-bulk-actions.md) | done | 9a07a8f |
| [04-kanban](../steps/faz-4/04-kanban.md) | done | 902be30 |
| [05-master-detail](../steps/faz-4/05-master-detail.md) | done | 81153ff |
| [06-dashboard](../steps/faz-4/06-dashboard.md) | done | 3b22a43 |
| [07-calendar](../steps/faz-4/07-calendar.md) | done | b84a865 |
| [08-custom-page](../steps/faz-4/08-custom-page.md) | done | c8c2da2 |
| [09-views-e2e](../steps/faz-4/09-views-e2e.md) | done | e2a21e2 |
| [10-faz-5-plani](../steps/faz-4/10-faz-5-plani.md) | done | 217fcb5 |

### 01-view-spec — done (b632bee)
- Has: packages/spec/src/views.ts (`parseViews`, `objectFields`, VIEW_SCHEMAS, BLOCK_SCHEMAS, VIEW_TYPES); model.ts ViewDef (list/form/kanban/calendar/master_detail), MenuGroup, PageDef, Block; SpecModel.views/menu/pages (optional); codes VW001–VW007; `specdesk schema views` (`viewsSummary`); fixtures spec/fixtures/views, views-errors; examples/purchasing/views (purchase_order list/form/board, _app.yaml menu)
- Next step uses: `model.views` (find by object+name), FormViewDef.layout/rules, ListViewDef.columns/sort/filter/page_size, `model.menu`; views.ts in ui (`navigation`, `listView`, `formView`)
- Run: pnpm specdesk check examples/purchasing
- Decision: D-054; D-008 moved to docs/history/decisions-archive.md (60-line rule)

### 02-list-and-form-views — done (3519ba6)
- Has: ui model/views.ts (listViews, listQuery, navGroups, formView sections+rules), filters.ts (withDefaults, matches); app/list.tsx view tabs, app/form.tsx Sections (labelled sections, 1–3 column grid, tablist); route `/<object>/views/<name>`; text render sections/tabs/nav groups
- Next step uses: `listQuery(model, object, query, view)`, `findView`, `ListPage({def, view})`, `withoutViews(model)` (testing) for D-043-default tests
- Run: npx vitest run --project ui packages/ui/src/app/views.test.tsx
- Decision: D-055 (base filter, view defaults, client-side rules, "Other" section)
- Open: menu icons not in the view spec yet (no icon set chosen); non-list views on `/views/` redirect to the list until 04–07

### 03-saved-filters-and-bulk-actions — done (9a07a8f)
- Has: core data/saved-filters.ts (createSavedFilters list/create/update/remove), table sd_core.saved_filters; server `/_views/filters` CRUD + OpenAPI; ui DataSource.filters/saveFilter/updateFilter/deleteFilter; app/list-tools.tsx (SavedFilters, BulkBar); model runBulk, savedKey; ListViewModel.saved/canDelete/bulk/rows[].version
- Next step uses: `ListPage` toolbar slots (view tabs, SavedFilters, BulkBar), `runBulk(source, object, rows, action)`
- Run: npx vitest run --project ui packages/ui/src/app/list-tools.test.tsx
- Decision: D-056 (sharing needs create permission; bulk = one request per row)
- Open: text render prints `saved ...` in the header and a `selection:` line; saved filters are not shown in the e2e flow yet

### 04-kanban — done (902be30)
- Has: ui model/board.ts (boardQuery, boardView, loadBoardView, moveCard, BOARD_LIMIT), app/board.tsx (BoardPage: drag, keyboard lift/move/drop, rollback alert), text renderBoard; route `/<object>/views/<kanban>`; ViewTabs/FilterBar exported from list.tsx; tabs list list+kanban views
- Next step uses: `objectDef/fieldOf/cell/fmtOf` (internal exports of views.ts), `ViewTabs`, fake source ops eq/ne/in/like
- Run: npx vitest run --project ui packages/ui/src/app/board.test.tsx
- Decision: D-057 (one page of 500 cards, versioned PATCH, read-only for system fields)
- Open: interim report docs/reports/2026-12-13-faz-4-ara.md

### 05-master-detail — done (81153ff)
- Has: ui model/views.ts (loadRelated, prefillOf, RelatedListModel, formView `prefill`, loadFormView fills `related`), app/master-detail.tsx (MasterDetailPage, listbox + FormPage), form.tsx RelatedLists; spec link `filter` (SD044) used by LinkPicker/pickQuery; CLI `/<object>/views/<name>/<id|@n>`; examples views/supplier.yaml (browse, related POs), views/purchase_request.yaml
- Next step uses: `objectDef/fieldOf/cell/fmtOf`, `ViewTabs`, `TAB_TYPES` in views.ts (add calendar there)
- Run: npx vitest run --project ui packages/ui/src/app/master-detail.test.tsx
- Decision: D-058 (link filter in picker only; related create via URL pre-fill)
- Open: link filters are not checked by the server on save; no `$field` references in link filters

### 06-dashboard — done (3b22a43)
- Has: core data/aggregate.ts (parseAggregate, QL006) + records.aggregate; server `/:object/_aggregate` + OpenAPI; ui DataSource.aggregate; model/dashboard.ts (loadDashboard, periodStart/addPeriods/periodLabel); app/dashboard.tsx (DashboardPage, route `/p/:page`), app/charts.tsx (Chart); renderDashboard; CLI `/p/<page>`; nav `page:<name>` items; tokens `--sd-chart-1..8`
- Next step uses: `periodStart/addPeriods` (calendar ranges), `DataSource.aggregate`, `TAB_TYPES` in views.ts
- Run: npx vitest run --project ui packages/ui/src/app/dashboard.test.tsx
- Decision: D-059
- Open: computed fields are not stored yet (Phase 5), so money KPIs over grand_total are empty in sample data; charts not yet looked at in a real browser (09-views-e2e)

### 07-calendar — done (b84a865)
- Has: ui model/calendar.ts (calendarRange, calendarState, calendarQueries, calendarView, loadCalendarView, reschedule, addDays), app/calendar.tsx (CalendarPage), renderCalendar; CLI `/<object>/views/<calendar>?_at=&_mode=`; examples purchase_order `schedule` view; filters.ts treats `_`-keys as page state
- Next step uses: view pages share `ViewTabs`/`FilterBar` (list.tsx); `TAB_TYPES` (views.ts); `page` blocks in model/dashboard.ts
- Run: npx vitest run --project ui packages/ui/src/app/calendar.test.tsx
- Decision: D-060
- Open: datetime records are placed by their UTC day; no time grid in week mode

### 08-custom-page — done (c8c2da2)
- Has: ui/model/markdown.ts (parseMarkdown, markdownLines, safeHref), app/markdown.tsx (Markdown), model/dashboard.ts linkAllowed; `home` page is the `/` start screen; pages in palette
- Next step uses: `render --text <dir> /p/home`, goldens home-page*, examples `_app.yaml` home page
- Run: npx vitest run --project ui packages/ui/src/app/page.test.tsx
- Decision: D-061 (safe markdown subset, link visibility by screen permission, `home` page)
- Open: markdown links in text blocks are not checked by `specdesk check`; TR text render shows "this ay" (English keywords + localized period)

### 09-views-e2e — done (e2a21e2)
- Has: examples views/item.yaml (list, form sections, `by_unit` board); ui-e2e "a buyer works with views" (board move, filter + saved filter, bulk set, dashboard); scripts/ui-smoke.mjs seeds items/orders via API, screenshots 4-board, 5-dashboard, 6-home-page; charts.tsx value labels
- Next step uses: render --text sizes (bytes): / 173, /p/home 1048, /p/overview 492, PO list 601, PO form 641, PO board 467, PO calendar 331, supplier browse 698, item board 302
- Run: npx vitest run --project ui-e2e; pnpm smoke:ui
- Decision: D-062
- Open: nightly smoke green on GitHub (dispatch); "Order value" KPI empty until computed fields are stored (Phase 5)

### 10-faz-5-plani — done (217fcb5)
- Has: docs/steps/faz-5/01..10; D-063 (expression language), D-064 (hook API); phase report docs/reports/2026-12-13-faz-4-faz-sonu.md; Phase 4 table + notes in docs/history/faz-4.md
- Next step uses: computed exprs in examples/purchasing objects (`sum(lines.qty * lines.estimated_price)`, `qty * price`, `subtotal + tax_total`); `computed` is still unchecked text in packages/spec model
- Run: pnpm -s specdesk check examples/purchasing
- Decision: D-063, D-064; Node 22.23 imports `.ts` hooks without flags (checked)
- Open: `schema` summary has 9 bytes left (2191/2200) — shorten before adding expression/workflow lines; DECISIONS.md is 70 lines but has no changed decisions to archive
