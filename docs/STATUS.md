# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-16/01b-search-ui
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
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
| [01b-search-ui](steps/faz-16/01b-search-ui.md) | pending | |
| [02-global-search](steps/faz-16/02-global-search.md) | pending | |
| [03-personal-views](steps/faz-16/03-personal-views.md) | pending | |
| [04-proposal-followups](steps/faz-16/04-proposal-followups.md) | pending | |
| [05-search-eval](steps/faz-16/05-search-eval.md) | pending | |
| [06-phase-16-close](steps/faz-16/06-phase-16-close.md) | pending | |

## Latest handoff notes

### faz-16/01a-search-query — done (d3e569d)
- Has: spec search.ts (`searchFields`, `SEARCH_TYPES`), object `search: [fields]` + SD046; core query.ts `q=` → Condition `{field: '$q', op: 'search', value: words, fields}` (QL007), records.ts condition/searchRank (list, aggregate); OpenAPI `q`; docs concepts.md
- Next step uses: list query text `q=<words>` (URL and saved filters), `searchFields(def)` from @specdesk/spec/browser for the fake source and picker
- Run: `npx vitest run packages/core/src/data/query.test.ts packages/server/src/app.test.ts`
- Decision: D-186 (ILIKE per word over search fields; no index until 16/05 measures)
- Open: a field named `q` cannot be filtered (like sort/limit); MCP tools list unchanged (budget 4892/4900), q= is in `schema`

### faz-15/06-phase-15-close — done (see log)
- Has: docs/reports/2026-12-20-faz-15-faz-sonu.md; Phase 15 table and older notes in docs/history/faz-15.md; PROJECT.md §5 Phase 16; D-185
- Next step uses: docs/steps/faz-16/01..06; spec schema.ts (object `search`), core data/query.ts (ListQuery), platform migration plan, ui app/list.tsx
- Run: pnpm test
- Open: release decisions (docs/RELEASE.md); approver notification for proposals; live updates with token auth

### faz-15/05b-proposals-ui — done (100c157)
- Has: ui model/proposals.ts (`loadProposals`, `proposalModels`, `proposalLines`), app/proposals.tsx (`ProposalsPage` at /_proposals, `ProposalActions`, `useDecide`), activity.ts (`valueText`, `proposalWhat`, `proposedLines`), DataSource proposals/approveProposal/rejectProposal; core timeline proposal kinds and live kind `proposal`; `specdesk mcp --agent`; eval task fields `setup`, `agent`, render `absent`.
- Next step uses: docs/site/proposals.md; eval results in packages/evals/results/2026-12-20-sonnet-subagent-proposals.jsonl.
- Run: `npx vitest run packages/ui/src/app/proposals.test.tsx packages/evals/src/harness.test.ts -t triage`
- Decision: D-184.
- Open: no notification to approvers when a proposal arrives; llms.txt is at 4091/4096 bytes and does not mention proposals.

## Tried and dropped
- (none)
