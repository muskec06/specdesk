# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 09-views-e2e
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 4 interim 2](reports/2026-12-13-faz-4-ara-2.md)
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
| [07-calendar](steps/faz-4/07-calendar.md) | done | b84a865 |
| [08-custom-page](steps/faz-4/08-custom-page.md) | done | c8c2da2 |
| [09-views-e2e](steps/faz-4/09-views-e2e.md) | pending | |
| [10-faz-5-plani](steps/faz-4/10-faz-5-plani.md) | pending | |

## Latest handoff notes

### 08-custom-page — done (c8c2da2)
- Has: ui/model/markdown.ts (parseMarkdown, markdownLines, safeHref), app/markdown.tsx (Markdown), model/dashboard.ts linkAllowed; `home` page is the `/` start screen; pages in palette
- Next step uses: `render --text <dir> /p/home`, goldens home-page*, examples `_app.yaml` home page
- Run: npx vitest run --project ui packages/ui/src/app/page.test.tsx
- Decision: D-061 (safe markdown subset, link visibility by screen permission, `home` page)
- Open: markdown links in text blocks are not checked by `specdesk check`; TR text render shows "this ay" (English keywords + localized period)

### 07-calendar — done (b84a865)
- Has: ui model/calendar.ts (calendarRange, calendarState, calendarQueries, calendarView, loadCalendarView, reschedule, addDays), app/calendar.tsx (CalendarPage), renderCalendar; CLI `/<object>/views/<calendar>?_at=&_mode=`; examples purchase_order `schedule` view; filters.ts treats `_`-keys as page state
- Next step uses: view pages share `ViewTabs`/`FilterBar` (list.tsx); `TAB_TYPES` (views.ts); `page` blocks in model/dashboard.ts
- Run: npx vitest run --project ui packages/ui/src/app/calendar.test.tsx
- Decision: D-060
- Open: datetime records are placed by their UTC day; no time grid in week mode

### 06-dashboard — done (3b22a43)
- Has: core data/aggregate.ts (parseAggregate, QL006) + records.aggregate; server `/:object/_aggregate` + OpenAPI; ui DataSource.aggregate; model/dashboard.ts (loadDashboard, periodStart/addPeriods/periodLabel); app/dashboard.tsx (DashboardPage, route `/p/:page`), app/charts.tsx (Chart); renderDashboard; CLI `/p/<page>`; nav `page:<name>` items; tokens `--sd-chart-1..8`
- Next step uses: `periodStart/addPeriods` (calendar ranges), `DataSource.aggregate`, `TAB_TYPES` in views.ts
- Run: npx vitest run --project ui packages/ui/src/app/dashboard.test.tsx
- Decision: D-059
- Open: computed fields are not stored yet (Phase 5), so money KPIs over grand_total are empty in sample data; charts not yet looked at in a real browser (09-views-e2e)

## Tried and dropped
- (none)
