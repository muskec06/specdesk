# Phase 16 — history

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01a-search-query](../steps/faz-16/01a-search-query.md) | done | d3e569d |
| [01b-search-ui](../steps/faz-16/01b-search-ui.md) | done | bcbd899 |
| [02a-search-api](../steps/faz-16/02a-search-api.md) | done | 951952b |
| [02b-search-palette](../steps/faz-16/02b-search-palette.md) | done | 505e8e9 |
| [03a-views-api](../steps/faz-16/03a-views-api.md) | done | 8350178 |
| [03b-views-ui](../steps/faz-16/03b-views-ui.md) | done | 68af36f |
| [04a-proposal-notices](../steps/faz-16/04a-proposal-notices.md) | done | 4d7e90b |
| [04b-live-ticket](../steps/faz-16/04b-live-ticket.md) | done | e36c90c |
| [05-search-eval](../steps/faz-16/05-search-eval.md) | done | 6334a47 |
| [06-phase-16-close](../steps/faz-16/06-phase-16-close.md) | done | 4e00c55 |

## Handoff notes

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

### faz-16/04a-proposal-notices — done (4d7e90b)
- Has: core proposals.ts `notifyDeciders` (ProposalServices.notifier; members who pass `mayDecide`, one notice "X proposes …" → /_proposals; agent key owner included); server wires the app notifier (email with the outbox); ui proposals.tsx selection (checkbox, X key), toolbar "Approve N"/"Reject N", `useDecide().approveMany/rejectMany` (one call each, failures listed)
- Next step uses: server live route (`/_live`, createLiveHub), auth.ts bearer handling, ui http source `live()`
- Run: `npx vitest run packages/core/src/data/proposals.test.ts packages/ui/src/app/proposals.test.tsx`
- Decision: D-189 (deciders notified at propose time; bulk decide is per-item calls)
- Open: step 04 split into 04a/04b; a field named `q` cannot be filtered; MCP tools list at 4899/4900 bytes

### faz-16/04b-live-ticket — done (e36c90c)
- Has: core platform `liveTicket(tokenId, ttl)`, `resolveTicket(ticket, now)` (stateless HMAC keyed by token_hash, `LIVE_TICKET_SECONDS` 60), shared `lookup`; server POST /_live/ticket (agent keys too), `/_live?ticket=` only, AU013; ui `liveStream(url | () => Promise<string>)`, the HTTP source with a token uses tickets
- Next step uses: core data/search.ts `searchApp`, records.ts `q=` condition, evals/ for the search eval
- Run: `npx vitest run packages/server/src/live.test.ts packages/ui/src/model/live.test.ts`
- Decision: D-190 (stateless tickets, not single-use); interim report docs/reports/2026-12-21-faz-16-ara-2.md
- Open: a field named `q` cannot be filtered; MCP tools list at 4899/4900 bytes

### faz-16/05-search-eval — done (6334a47)
- Has: records.ts `haystack` (search fields matched as one text, D-191); scripts/bench.mjs seeds 100k suppliers too, six search cases with checked hit counts, p95 held to 200 ms (local: search p95 96–137 ms); `data seed` reruns and handles unique fields; eval task `find-records` (Sonnet 2/2, 7–9 calls), replay `$id:<text>`; llms.txt names search
- Next step uses: reports/TEMPLATE.md, packages/evals/results/README.md, PROJECT.md for the next phase
- Run: `DATABASE_URL=… node scripts/bench.mjs`; `npx vitest run packages/evals -t find-records`
- Decision: D-191 (no search index yet; pg_trgm on the joined text is the next step)
- Open: a proposal's field names are not checked until approval; a field named `q` cannot be filtered; llms.txt 4092/4096, MCP tools list 4899/4900 bytes

### faz-16/06-phase-16-close — done (4e00c55)
- Has: report docs/reports/2026-12-22-faz-16-faz-sonu.md; steps docs/steps/faz-17/01–06; Phase 16 table in docs/history/faz-16.md
- Next step uses: core data/proposals.ts `propose`, data/validate.ts, spec load.ts/codes.ts (reserved field names)
- Run: `npx vitest run packages/core/src/data/proposals.test.ts`
- Decision: D-192 (Phase 17 = helpdesk built by an agent, its gaps, small models)
- Open: release decisions (docs/RELEASE.md) still with the user
