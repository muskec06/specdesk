# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-16/03b-views-ui
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-21-faz-16-ara.md](reports/2026-12-21-faz-16-ara.md)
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
| [02b-search-palette](steps/faz-16/02b-search-palette.md) | done | 505e8e9 |
| [03a-views-api](steps/faz-16/03a-views-api.md) | done | 8350178 |
| [03b-views-ui](steps/faz-16/03b-views-ui.md) | pending | |
| [04-proposal-followups](steps/faz-16/04-proposal-followups.md) | pending | |
| [05-search-eval](steps/faz-16/05-search-eval.md) | pending | |
| [06-phase-16-close](steps/faz-16/06-phase-16-close.md) | pending | |

## Latest handoff notes

### faz-16/03a-views-api — done (8350178)
- Has: core saved-filters.ts (columns/density, `setDefault`, `clearDefault`, `dropped`), schema 11 (saved_filters.columns|density, sd_core.list_defaults); routes POST /_views/filters/:id/default, DELETE /_views/default?object=; ui views.ts `appliedView`, `effectiveQuery`, `listColumns`, ListViewModel.applied|density, Column.width; DataSource set/clearDefaultFilter (HTTP, node, fake); render `(default)`, density, dropped notice
- Next step uses: `source.updateFilter(id, {columns, density})`, `source.saveFilter({..., columns})`, `setDefaultFilter`/`clearDefaultFilter`; vm.applied, vm.columns[].width, vm.density; list-tools.tsx SavedFilters
- Run: `npx vitest run packages/core/src/data/saved-filters.test.ts packages/ui/src/app/list.test.tsx`
- Decision: D-188
- Open: the list page shows the view's columns but has no chooser yet and ignores widths/density (03b)

### faz-16/02b-search-palette — done (505e8e9)
- Has: ui app/palette.tsx (sections: recent, commands, record groups with "All N"; 200 ms settle; `aria-busy` while searching), model/recent.ts (`recentRecords`, `rememberRecord`, per user in localStorage), form.tsx remembers opened records; i18n `palette.recent|commands|searching`
- Next step uses: model/views.ts `savedKey`, core data/saved-filters.ts (`SavedFilter`), ui app/list.tsx columns (`vm.columns`), SavedFilters in list-tools.tsx
- Run: `npx vitest run packages/ui/src/app/app.test.tsx`
- Report: docs/reports/2026-12-21-faz-16-ara.md

### faz-16/02a-search-api — done (951952b)
- Has: core data/search.ts (`searchApp(records, model, ctx, q, limit)` → SearchGroup[] | QueryIssue[], SEARCH_LIMIT); GET /_search (+ OpenAPI SearchGroup); ui model/search.ts (`loadSearch`, `searchGroups` → SearchGroupModel with hits/more), DataSource.search (HTTP, node, fake), text `renderSearch`; CLI render `/_search?q=`; MCP `data` list `object: *`
- Next step uses: `source.search(q, limit)`, `searchGroups(model, items, q, lang)`, palette.tsx `CommandPalette`/`useCommands`; i18n `palette.records`, `search.more`, `search.empty`
- Run: `npx vitest run packages/core/src/data/search.test.ts packages/server/src/app.test.ts`
- Decision: D-187 (one q= per readable object; title first in default search fields)
- Open: MCP tools list at 4899/4900 bytes; next agent-facing change must trim first

## Tried and dropped
- (none)
