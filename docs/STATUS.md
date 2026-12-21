# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04b-live-ticket
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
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
| [03b-views-ui](steps/faz-16/03b-views-ui.md) | done | 68af36f |
| [04a-proposal-notices](steps/faz-16/04a-proposal-notices.md) | done | 4d7e90b |
| [04b-live-ticket](steps/faz-16/04b-live-ticket.md) | pending | |
| [05-search-eval](steps/faz-16/05-search-eval.md) | pending | |
| [06-phase-16-close](steps/faz-16/06-phase-16-close.md) | pending | |

## Latest handoff notes

### faz-16/04a-proposal-notices — done (4d7e90b)
- Has: core proposals.ts `notifyDeciders` (ProposalServices.notifier; members who pass `mayDecide`, one notice "X proposes …" → /_proposals; agent key owner included); server wires the app notifier (email with the outbox); ui proposals.tsx selection (checkbox, X key), toolbar "Approve N"/"Reject N", `useDecide().approveMany/rejectMany` (one call each, failures listed)
- Next step uses: server live route (`/_live`, createLiveHub), auth.ts bearer handling, ui http source `live()`
- Run: `npx vitest run packages/core/src/data/proposals.test.ts packages/ui/src/app/proposals.test.tsx`
- Decision: D-189 (deciders notified at propose time; bulk decide is per-item calls)
- Open: step 04 split into 04a/04b; a field named `q` cannot be filtered; MCP tools list at 4899/4900 bytes

### faz-16/03b-views-ui — done (68af36f)
- Has: ui app/columns.tsx (`ColumnChooser`: show/hide, reorder by drag or Alt+↑/↓, density; `ResizeHandle`: drag or ←/→ 16px, 40–800); list.tsx draft state (`ListDraft`, widths kept out of the query key), th/td widths, density padding, `data-density`; list-tools.tsx SavedFilters: Save as view, Update, Reset, Make default, Clear default, dropped notice
- Next step uses: nothing new; proposals code (core proposals.ts, ui proposals.tsx) for 16/04
- Run: `npx vitest run packages/ui/src/app/columns.test.tsx`
- Open: a field named `q` cannot be filtered; MCP tools list at 4899/4900 bytes (trim before adding)

### faz-16/03a-views-api — done (8350178)
- Has: core saved-filters.ts (columns/density, `setDefault`, `clearDefault`, `dropped`), schema 11 (saved_filters.columns|density, sd_core.list_defaults); routes POST /_views/filters/:id/default, DELETE /_views/default?object=; ui views.ts `appliedView`, `effectiveQuery`, `listColumns`, ListViewModel.applied|density, Column.width; DataSource set/clearDefaultFilter (HTTP, node, fake); render `(default)`, density, dropped notice
- Next step uses: `source.updateFilter(id, {columns, density})`, `source.saveFilter({..., columns})`, `setDefaultFilter`/`clearDefaultFilter`; vm.applied, vm.columns[].width, vm.density; list-tools.tsx SavedFilters
- Run: `npx vitest run packages/core/src/data/saved-filters.test.ts packages/ui/src/app/list.test.tsx`
- Decision: D-188
- Open: the list page shows the view's columns but has no chooser yet and ignores widths/density (03b)

## Tried and dropped
- (none)
