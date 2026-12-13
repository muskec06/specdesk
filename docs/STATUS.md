# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-5/10-faz-6-plani
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 5 interim 3](reports/2026-12-13-faz-5-ara-3.md)
**Completed phases:** 0, 1, 2, 3, 4

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | active |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 5 — Business logic

| Step | Status | Commit |
| --- | --- | --- |
| [01-expression-language](steps/faz-5/01-expression-language.md) | done | b837317 |
| [02a-computed-fields-stored](steps/faz-5/02a-computed-fields-stored.md) | done | 3717ede |
| [02b-fetch-and-link-filters](steps/faz-5/02b-fetch-and-link-filters.md) | done | a0f27ae |
| [02c-computed-in-ui](steps/faz-5/02c-computed-in-ui.md) | done | ae04340 |
| [02d-computed-backfill](steps/faz-5/02d-computed-backfill.md) | done | 9705676 |
| [03a-hook-spec](steps/faz-5/03a-hook-spec.md) | done | 1e42edf |
| [03b-hook-runtime](steps/faz-5/03b-hook-runtime.md) | done | 7954df3 |
| [04-workflow-spec](steps/faz-5/04-workflow-spec.md) | done | 9548554 |
| [05-workflow-runtime](steps/faz-5/05-workflow-runtime.md) | done | 31f2e1a |
| [06a-workflow-form](steps/faz-5/06a-workflow-form.md) | done | 56480d1 |
| [06b-workflow-board-bulk](steps/faz-5/06b-workflow-board-bulk.md) | done | a09ae1b |
| [07a-notifications-core](steps/faz-5/07a-notifications-core.md) | done | e74e0a8 |
| [07b-notifications-ui](steps/faz-5/07b-notifications-ui.md) | done | 1c51567 |
| [08-scheduled-jobs](steps/faz-5/08-scheduled-jobs.md) | done | 336c6a0 |
| [09-logic-e2e](steps/faz-5/09-logic-e2e.md) | pending | |
| [10-faz-6-plani](steps/faz-5/10-faz-6-plani.md) | pending | |

## Latest handoff notes

### faz-5/09-logic-e2e — done (e672b10)
- Has: ui-e2e `purchasing logic over HTTP` (request submit with fetched price → approver bell + approve → buyer order with computed totals → board approve/send); e2e server now loads hooks and seeds item H-1 with a last price; api.test `keeps hooks and transitions fast`; ui-smoke steps 7–9 (transition, bell, approval)
- Measured: `render --text` po-form 727 B, pr-form 648 B (with transitions line); PGlite avg save with 2 hooks 8.6 ms, transition with notify 7.8 ms
- Next step uses: Phase 5 is feature-complete; plan Phase 6 from PROJECT.md
- Run: pnpm -s exec vitest run --project ui-e2e; node scripts/ui-smoke.mjs (after build + build:app)
- Decision: D-079 (logic e2e in the flow file, 500 ms budgets)
- Open: no email sender; missed job runs not replayed; no job run UI; calendar color_by ignores badge tones

### 08-scheduled-jobs — done (336c6a0)
- Has: spec/src/cron.ts (parseCron, nextRun), AppDef.jobs (JB001/JB002), core/src/jobs (createJobRunner tick/run/start/stop, loadJobs, JobContext), sd_core.jobs + job_runs, cli jobs.ts (list/run), serve starts the runner; examples hooks/_jobs.ts flag_overdue
- Next step uses: `createJobRunner({db, model, jobs, clock})`, `records.transition`, inbox API for the end-to-end logic scenario
- Run: npx vitest run --project node packages/core/src/jobs packages/cli/src/jobs.test.ts
- Decision: D-078
- Open: missed runs are not replayed; job runs have no API/UI yet

### 07b-notifications-ui — done (1c51567)
- Has: ui/app/bell.tsx (Bell, INBOX_POLL_MS), ui/model/inbox.ts (inboxView, loadInbox), DataSource notifications/unreadCount/markRead/markAllRead (HTTP, node, fake), text renderInbox, cli route /_inbox (+ sample notifications)
- Next step uses: `createNotifier`/`inAppChannel` from core for job results; records service for job writes
- Run: npx vitest run --project ui packages/ui/src/app/bell.test.tsx
- Decision: D-077
- Open: none

## Tried and dropped
- (none)
