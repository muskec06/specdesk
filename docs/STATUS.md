# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03-a-click-narrows
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-26-faz-29-faz-sonu.md](reports/2026-12-26-faz-29-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29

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
| 30 | Living dashboards | active |

## Phase 30 — Living dashboards

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-at-the-start](steps/faz-30/01-room-at-the-start.md) | done | 3dff6c8 |
| [02a-filters-of-a-page](steps/faz-30/02a-filters-of-a-page.md) | done | f94b44e |
| [02b-page-filters-in-the-studio](steps/faz-30/02b-page-filters-in-the-studio.md) | done | b3ce2be |
| [03-a-click-narrows](steps/faz-30/03-a-click-narrows.md) | pending | |
| [04-cross-table](steps/faz-30/04-cross-table.md) | pending | |
| [05-over-time](steps/faz-30/05-over-time.md) | pending | |
| [06-colours-by-rule](steps/faz-30/06-colours-by-rule.md) | pending | |
| [07-phase-30-close](steps/faz-30/07-phase-30-close.md) | pending | |

## Latest handoff notes

### faz-30/02b — done (6400029)

- There: ui `model/page-filter-editor.ts` (`filterRows`, `newFilters`, `followFields`, `followOps`), `app/page-filter-editor.tsx` (`FiltersEditor`); spec `PAGE_FILTER_KINDS`, `unlikeFilter`; `PageInfo.filters`.
- Fixed: text typed in a studio box was lost when the file was read again before the box was left (the likely cause of the failure in 02a; proven by a test in studio-sync.test.tsx). `patchYaml` moves and renames a key made in the same patch.
- For the next step: `followFilters` and `followedBlock` in `model/page-filters.ts` add a choice to a block; `groupFilter` in `model/report.ts` writes one group of a chart as a filter.
- Run: `node scripts/ui-studio.mjs`
- Decision: D-293.
- Open: the start value of a record filter is written in the file only; the studio bundle is at 98.6 of 100 KB.

### faz-30/02a — done (f94b44e)

- There: spec `page-filter.ts` (`PAGE_PERIODS`, `parsePagePeriod`, `filteredObject`), `pageFilter` in views.ts (VW018); ui `model/page-filters.ts` (`pageFilters`, `chooseFilter`, `followedBlock`), `model/periods.ts`, `app/page-filters.tsx`; `loadDashboard(…, query)`.
- For the next step: `PageDef.filters` is a list of `{name, kind, label?, on, default?, to?}`; the YAML is a map by name. 02b removes `'page.filters'` from `PLANNED` in studio-coverage.test.ts and shows the preview with the filters (its frame reads the route's query already).
- Run: `pnpm specdesk render --text examples/purchasing '/p/overview?period=last_month&supplier=@2'`
- Decision: D-292; options of a choice must be the same in every object of `on`.
- Problem: `ui-studio.mjs` failed once in the full gate (then passed 5 of 5): a name typed in the public form editor was not saved. Cause not found, see 02b. Open: one option at a time; a list of a page is asked again for every choice, nothing is kept ahead; between two days a tile has no trend.

### faz-30/01 — done (3dff6c8)

- There: the start is 227.6 KB (was 259), budget 232. Parts of their own: `login`, `form`, `dashboard` (with its model), `bulk-bar`, `component-block`, and `components/select.tsx` (Radix' list, only for app components).
- For the next step: `lazyPage(load, wait)` with `.ahead()`; `aheadOf(path)` and `dailyParts()` in screens.tsx; `LoadingRows` is the outline of a waiting screen. What a page's filters need belongs into the `dashboard` part (5.5 KB of 20), not into model/views.ts, which the start loads.
- Run: `pnpm -s --filter @specdesk/ui build:app && node scripts/bundle-size.mjs`
- Decision: D-291
- Found: the studio's preview took a screen for drawn while its part was still held back by React (up to 300 ms); it now asks `partsComing()`.

## Tried and dropped
- (none)
