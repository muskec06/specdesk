# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-phase-16-close
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-21-faz-16-ara-2.md](reports/2026-12-21-faz-16-ara-2.md)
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
| [04b-live-ticket](steps/faz-16/04b-live-ticket.md) | done | e36c90c |
| [05-search-eval](steps/faz-16/05-search-eval.md) | done | 6334a47 |
| [06-phase-16-close](steps/faz-16/06-phase-16-close.md) | pending | |

## Latest handoff notes

### faz-16/05-search-eval — done (6334a47)
- Has: records.ts `haystack` (search fields matched as one text, D-191); scripts/bench.mjs seeds 100k suppliers too, six search cases with checked hit counts, p95 held to 200 ms (local: search p95 96–137 ms); `data seed` reruns and handles unique fields; eval task `find-records` (Sonnet 2/2, 7–9 calls), replay `$id:<text>`; llms.txt names search
- Next step uses: reports/TEMPLATE.md, packages/evals/results/README.md, PROJECT.md for the next phase
- Run: `DATABASE_URL=… node scripts/bench.mjs`; `npx vitest run packages/evals -t find-records`
- Decision: D-191 (no search index yet; pg_trgm on the joined text is the next step)
- Open: a proposal's field names are not checked until approval; a field named `q` cannot be filtered; llms.txt 4092/4096, MCP tools list 4899/4900 bytes

### faz-16/04b-live-ticket — done (e36c90c)
- Has: core platform `liveTicket(tokenId, ttl)`, `resolveTicket(ticket, now)` (stateless HMAC keyed by token_hash, `LIVE_TICKET_SECONDS` 60), shared `lookup`; server POST /_live/ticket (agent keys too), `/_live?ticket=` only, AU013; ui `liveStream(url | () => Promise<string>)`, the HTTP source with a token uses tickets
- Next step uses: core data/search.ts `searchApp`, records.ts `q=` condition, evals/ for the search eval
- Run: `npx vitest run packages/server/src/live.test.ts packages/ui/src/model/live.test.ts`
- Decision: D-190 (stateless tickets, not single-use); interim report docs/reports/2026-12-21-faz-16-ara-2.md
- Open: a field named `q` cannot be filtered; MCP tools list at 4899/4900 bytes

### faz-16/04a-proposal-notices — done (4d7e90b)
- Has: core proposals.ts `notifyDeciders` (ProposalServices.notifier; members who pass `mayDecide`, one notice "X proposes …" → /_proposals; agent key owner included); server wires the app notifier (email with the outbox); ui proposals.tsx selection (checkbox, X key), toolbar "Approve N"/"Reject N", `useDecide().approveMany/rejectMany` (one call each, failures listed)
- Next step uses: server live route (`/_live`, createLiveHub), auth.ts bearer handling, ui http source `live()`
- Run: `npx vitest run packages/core/src/data/proposals.test.ts packages/ui/src/app/proposals.test.tsx`
- Decision: D-189 (deciders notified at propose time; bulk decide is per-item calls)
- Open: step 04 split into 04a/04b; a field named `q` cannot be filtered; MCP tools list at 4899/4900 bytes

## Tried and dropped
- (none)
