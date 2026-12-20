# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-15/06-phase-15-close
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-19-faz-14-faz-sonu.md](reports/2026-12-19-faz-14-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14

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
| 15 | Collaboration | active |

## Phase 15 — Collaboration

| Step | Status | Commit |
| --- | --- | --- |
| [00-agents-read-real-data](steps/faz-15/00-agents-read-real-data.md) | done | c987e19 |
| [01a-comments-api](steps/faz-15/01a-comments-api.md) | done | edf2507 |
| [01b-comments-ui](steps/faz-15/01b-comments-ui.md) | done | 7cbdc44 |
| [02a-assignments-api](steps/faz-15/02a-assignments-api.md) | done | 07974c7 |
| [02b-assignments-ui](steps/faz-15/02b-assignments-ui.md) | done | 005c459 |
| [03a-timeline-api](steps/faz-15/03a-timeline-api.md) | done | 9009a62 |
| [03b-timeline-ui](steps/faz-15/03b-timeline-ui.md) | done | 6e9cbb6 |
| [04a-live-server](steps/faz-15/04a-live-server.md) | done | 1c01a1b |
| [04b-live-ui](steps/faz-15/04b-live-ui.md) | done | 1b265ea |
| [05a-proposals-api](steps/faz-15/05a-proposals-api.md) | done | 1566857 |
| [05b-proposals-ui](steps/faz-15/05b-proposals-ui.md) | done | 100c157 |
| [06-phase-15-close](steps/faz-15/06-phase-15-close.md) | pending | |

## Latest handoff notes

### faz-15/05b-proposals-ui — done (100c157)
- Has: ui model/proposals.ts (`loadProposals`, `proposalModels`, `proposalLines`), app/proposals.tsx (`ProposalsPage` at /_proposals, `ProposalActions`, `useDecide`), activity.ts (`valueText`, `proposalWhat`, `proposedLines`), DataSource proposals/approveProposal/rejectProposal; core timeline proposal kinds and live kind `proposal`; `specdesk mcp --agent`; eval task fields `setup`, `agent`, render `absent`.
- Next step uses: docs/site/proposals.md; eval results in packages/evals/results/2026-12-20-sonnet-subagent-proposals.jsonl.
- Run: `npx vitest run packages/ui/src/app/proposals.test.tsx packages/evals/src/harness.test.ts -t triage`
- Decision: D-184.
- Open: no notification to approvers when a proposal arrives; llms.txt is at 4091/4096 bytes and does not mention proposals.

### faz-15/05a-proposals-api — done (1566857)
- Has: core data/proposals.ts (`createProposals(db, model, {records, comments})`: propose, list, get, approve, reject), sd_core.proposals + tokens.agent + audit.proposal_id (schema 10), Ctx `agent`/`proposal`, PE003, PL024–PL026; server `/_proposals` routes, AU012 guard for agent keys, keys `agent: true`; CLI `create-key --agent`; MCP `data` proposals on DATABASE_URL (+ `comment` op, `reason`).
- Next step uses: GET /_proposals?object&id&status, POST /_proposals/:id/approve|reject {note}; Proposal {id, object, record_id, operation, transition, values, reason, proposed_by, status, decided_by, note, result_id}.
- Run: `npx vitest run packages/core/src/data/proposals.test.ts packages/server/src/proposals.test.ts`
- Decision: D-183 (explicit proposals; agent keys refused other writes; approve as the approver).
- Open: no live event or notification for proposals yet (05b); MCP tools list at 4892/4900 bytes.

### faz-15/04b-live-ui — done (1b265ea)
- Has: ui model/source.ts (`LiveChange`, `LiveHandlers`, `DataSource.live`, `liveStream` with reopen backoff), model/live.ts (`liveKeys`, `batcher`, `createLiveBus`), app.tsx subscription (batched invalidation, refetch all on reconnect), form.tsx remote-change notice; fake source `live`/`emitLive`/`reopenLive`.
- Next step uses: `useApp().live?.on(fn)` for per-record changes; `liveKeys(e)` to extend what a change refreshes.
- Run: `npx vitest run packages/ui/src/model/live.test.ts packages/ui/src/app/activity.test.tsx`; `scripts/e2e-replicas.sh` (Docker).
- Decision: D-182 (one stream per tab, cookie only; forms never invalidated, notice when dirty).
- Open: no live updates with token auth (EventSource cannot send headers).

## Tried and dropped
- (none)
