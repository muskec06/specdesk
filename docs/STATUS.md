# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-16/02b-search-palette
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-20-faz-15-faz-sonu.md](reports/2026-12-20-faz-15-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15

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
| 16 | Search and views | active |

## Phase 16 — Search and views

| Step | Status | Commit |
| --- | --- | --- |
| [01a-search-query](steps/faz-16/01a-search-query.md) | done | d3e569d |
| [01b-search-ui](steps/faz-16/01b-search-ui.md) | done | bcbd899 |
| [02a-search-api](steps/faz-16/02a-search-api.md) | done | 951952b |
| [02b-search-palette](steps/faz-16/02b-search-palette.md) | pending | |
| [03-personal-views](steps/faz-16/03-personal-views.md) | pending | |
| [04-proposal-followups](steps/faz-16/04-proposal-followups.md) | pending | |
| [05-search-eval](steps/faz-16/05-search-eval.md) | pending | |
| [06-phase-16-close](steps/faz-16/06-phase-16-close.md) | pending | |

## Latest handoff notes

### faz-16/02a-search-api — done (951952b)
- Has: core data/search.ts (`searchApp(records, model, ctx, q, limit)` → SearchGroup[] | QueryIssue[], SEARCH_LIMIT); GET /_search (+ OpenAPI SearchGroup); ui model/search.ts (`loadSearch`, `searchGroups` → SearchGroupModel with hits/more), DataSource.search (HTTP, node, fake), text `renderSearch`; CLI render `/_search?q=`; MCP `data` list `object: *`
- Next step uses: `source.search(q, limit)`, `searchGroups(model, items, q, lang)`, palette.tsx `CommandPalette`/`useCommands`; i18n `palette.records`, `search.more`, `search.empty`
- Run: `npx vitest run packages/core/src/data/search.test.ts packages/server/src/app.test.ts`
- Decision: D-187 (one q= per readable object; title first in default search fields)
- Open: MCP tools list at 4899/4900 bytes; next agent-facing change must trim first

### faz-16/01b-search-ui — done (bcbd899)
- Has: ui app/list.tsx `SearchBox` (`/` focus, 250 ms debounce, Enter, Esc), model/filters.ts `searchOf`/`setSearch` (`q` reserved), ListViewModel.search + render `search "<words>"`; link-picker `pickQuery(def, search, filter)` uses `q=`; fake source matches q= like the server; Input takes `ref`
- Next step uses: `searchFields(def)`, list `q=` per object for `/_search`; palette.tsx `useCommands`/`CommandPalette`
- Run: `npx vitest run packages/ui/src/app/list.test.tsx packages/ui/src/model/filters.test.ts`
- Open: "Clear filters" on an empty list also clears the search; the filter bar's own clear keeps it

### faz-16/01a-search-query — done (d3e569d)
- Has: spec search.ts (`searchFields`, `SEARCH_TYPES`), object `search: [fields]` + SD046; core query.ts `q=` → Condition `{field: '$q', op: 'search', value: words, fields}` (QL007), records.ts condition/searchRank (list, aggregate); OpenAPI `q`; docs concepts.md
- Next step uses: list query text `q=<words>` (URL and saved filters), `searchFields(def)` from @specdesk/spec/browser for the fake source and picker
- Run: `npx vitest run packages/core/src/data/query.test.ts packages/server/src/app.test.ts`
- Decision: D-186 (ILIKE per word over search fields; no index until 16/05 measures)
- Open: a field named `q` cannot be filtered (like sort/limit); MCP tools list unchanged (budget 4892/4900), q= is in `schema`

## Tried and dropped
- (none)
