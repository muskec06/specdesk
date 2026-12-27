# faz-30: handoff notes

### faz-30/01 — done (3dff6c8)

- There: the start is 227.6 KB (was 259), budget 232. Parts of their own: `login`, `form`, `dashboard` (with its model), `bulk-bar`, `component-block`, and `components/select.tsx` (Radix' list, only for app components).
- For the next step: `lazyPage(load, wait)` with `.ahead()`; `aheadOf(path)` and `dailyParts()` in screens.tsx; `LoadingRows` is the outline of a waiting screen. What a page's filters need belongs into the `dashboard` part (5.5 KB of 20), not into model/views.ts, which the start loads.
- Run: `pnpm -s --filter @specdesk/ui build:app && node scripts/bundle-size.mjs`
- Decision: D-291
- Found: the studio's preview took a screen for drawn while its part was still held back by React (up to 300 ms); it now asks `partsComing()`.

### faz-30/02a — done (f94b44e)

- There: spec `page-filter.ts` (`PAGE_PERIODS`, `parsePagePeriod`, `filteredObject`), `pageFilter` in views.ts (VW018); ui `model/page-filters.ts` (`pageFilters`, `chooseFilter`, `followedBlock`), `model/periods.ts`, `app/page-filters.tsx`; `loadDashboard(…, query)`.
- For the next step: `PageDef.filters` is a list of `{name, kind, label?, on, default?, to?}`; the YAML is a map by name. 02b removes `'page.filters'` from `PLANNED` in studio-coverage.test.ts and shows the preview with the filters (its frame reads the route's query already).
- Run: `pnpm specdesk render --text examples/purchasing '/p/overview?period=last_month&supplier=@2'`
- Decision: D-292; options of a choice must be the same in every object of `on`.
- Problem: `ui-studio.mjs` failed once in the full gate (then passed 5 of 5): a name typed in the public form editor was not saved. Cause not found, see 02b. Open: one option at a time; a list of a page is asked again for every choice, nothing is kept ahead; between two days a tile has no trend.
