# Phase 16 — history

Older handoff notes of Phase 16 (moved from STATUS.md).

### faz-16/01a-search-query — done (d3e569d)
- Has: spec search.ts (`searchFields`, `SEARCH_TYPES`), object `search: [fields]` + SD046; core query.ts `q=` → Condition `{field: '$q', op: 'search', value: words, fields}` (QL007), records.ts condition/searchRank (list, aggregate); OpenAPI `q`; docs concepts.md
- Next step uses: list query text `q=<words>` (URL and saved filters), `searchFields(def)` from @specdesk/spec/browser for the fake source and picker
- Run: `npx vitest run packages/core/src/data/query.test.ts packages/server/src/app.test.ts`
- Decision: D-186 (ILIKE per word over search fields; no index until 16/05 measures)
- Open: a field named `q` cannot be filtered (like sort/limit); MCP tools list unchanged (budget 4892/4900), q= is in `schema`

### faz-16/01b-search-ui — done (bcbd899)
- Has: ui app/list.tsx `SearchBox` (`/` focus, 250 ms debounce, Enter, Esc), model/filters.ts `searchOf`/`setSearch` (`q` reserved), ListViewModel.search + render `search "<words>"`; link-picker `pickQuery(def, search, filter)` uses `q=`; fake source matches q= like the server; Input takes `ref`
- Next step uses: `searchFields(def)`, list `q=` per object for `/_search`; palette.tsx `useCommands`/`CommandPalette`
- Run: `npx vitest run packages/ui/src/app/list.test.tsx packages/ui/src/model/filters.test.ts`
- Open: "Clear filters" on an empty list also clears the search; the filter bar's own clear keeps it

### faz-16/02a-search-api — done (951952b)
- Has: core data/search.ts (`searchApp(records, model, ctx, q, limit)` → SearchGroup[] | QueryIssue[], SEARCH_LIMIT); GET /_search (+ OpenAPI SearchGroup); ui model/search.ts (`loadSearch`, `searchGroups` → SearchGroupModel with hits/more), DataSource.search (HTTP, node, fake), text `renderSearch`; CLI render `/_search?q=`; MCP `data` list `object: *`
- Next step uses: `source.search(q, limit)`, `searchGroups(model, items, q, lang)`, palette.tsx `CommandPalette`/`useCommands`; i18n `palette.records`, `search.more`, `search.empty`
- Run: `npx vitest run packages/core/src/data/search.test.ts packages/server/src/app.test.ts`
- Decision: D-187 (one q= per readable object; title first in default search fields)
- Open: MCP tools list at 4899/4900 bytes; next agent-facing change must trim first

### faz-16/02b-search-palette — done (505e8e9)
- Has: ui app/palette.tsx (sections: recent, commands, record groups with "All N"; 200 ms settle; `aria-busy` while searching), model/recent.ts (`recentRecords`, `rememberRecord`, per user in localStorage), form.tsx remembers opened records; i18n `palette.recent|commands|searching`
- Next step uses: model/views.ts `savedKey`, core data/saved-filters.ts (`SavedFilter`), ui app/list.tsx columns (`vm.columns`), SavedFilters in list-tools.tsx
- Run: `npx vitest run packages/ui/src/app/app.test.tsx`
- Report: docs/reports/2026-12-21-faz-16-ara.md

### faz-16/03a-views-api — done (8350178)
- Has: core saved-filters.ts (columns/density, `setDefault`, `clearDefault`, `dropped`), schema 11 (saved_filters.columns|density, sd_core.list_defaults); routes POST /_views/filters/:id/default, DELETE /_views/default?object=; ui views.ts `appliedView`, `effectiveQuery`, `listColumns`, ListViewModel.applied|density, Column.width; DataSource set/clearDefaultFilter (HTTP, node, fake); render `(default)`, density, dropped notice
- Next step uses: `source.updateFilter(id, {columns, density})`, `source.saveFilter({..., columns})`, `setDefaultFilter`/`clearDefaultFilter`; vm.applied, vm.columns[].width, vm.density; list-tools.tsx SavedFilters
- Run: `npx vitest run packages/core/src/data/saved-filters.test.ts packages/ui/src/app/list.test.tsx`
- Decision: D-188
- Open: the list page shows the view's columns but has no chooser yet and ignores widths/density (03b)

### faz-16/03b-views-ui — done (68af36f)
- Has: ui app/columns.tsx (`ColumnChooser`: show/hide, reorder by drag or Alt+↑/↓, density; `ResizeHandle`: drag or ←/→ 16px, 40–800); list.tsx draft state (`ListDraft`, widths kept out of the query key), th/td widths, density padding, `data-density`; list-tools.tsx SavedFilters: Save as view, Update, Reset, Make default, Clear default, dropped notice
- Next step uses: nothing new; proposals code (core proposals.ts, ui proposals.tsx) for 16/04
- Run: `npx vitest run packages/ui/src/app/columns.test.tsx`
- Open: a field named `q` cannot be filtered; MCP tools list at 4899/4900 bytes (trim before adding)
