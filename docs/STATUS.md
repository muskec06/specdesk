# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-proposal-checks
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-22-faz-16-faz-sonu.md](reports/2026-12-22-faz-16-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16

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
| 17 | Third reference app | active |

## Phase 17 — Third reference app

| Step | Status | Commit |
| --- | --- | --- |
| [01-proposal-checks](steps/faz-17/01-proposal-checks.md) | pending | |
| [02-helpdesk-build](steps/faz-17/02-helpdesk-build.md) | pending | |
| [03-my-work](steps/faz-17/03-my-work.md) | pending | |
| [04-helpdesk-gaps](steps/faz-17/04-helpdesk-gaps.md) | pending | |
| [05-small-models](steps/faz-17/05-small-models.md) | pending | |
| [06-phase-17-close](steps/faz-17/06-phase-17-close.md) | pending | |

## Latest handoff notes

### faz-16/06-phase-16-close — done (4e00c55)
- Has: report docs/reports/2026-12-22-faz-16-faz-sonu.md; steps docs/steps/faz-17/01–06; Phase 16 table in docs/history/faz-16.md
- Next step uses: core data/proposals.ts `propose`, data/validate.ts, spec load.ts/codes.ts (reserved field names)
- Run: `npx vitest run packages/core/src/data/proposals.test.ts`
- Decision: D-192 (Phase 17 = helpdesk built by an agent, its gaps, small models)
- Open: release decisions (docs/RELEASE.md) still with the user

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

## Tried and dropped
- (none)
