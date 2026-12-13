# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-5/07b-notifications-ui
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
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
| [07b-notifications-ui](steps/faz-5/07b-notifications-ui.md) | pending | |
| [08-scheduled-jobs](steps/faz-5/08-scheduled-jobs.md) | pending | |
| [09-logic-e2e](steps/faz-5/09-logic-e2e.md) | pending | |
| [10-faz-6-plani](steps/faz-5/10-faz-6-plani.md) | pending | |

## Latest handoff notes

### 07a-notifications-core — done (e74e0a8)
- Has: core/src/notify (createNotifier, inAppChannel, emailOutboxChannel, membersWithRole, fillTitle; createInbox list/unread/markRead/markAllRead), sd_core.notifications + outbox, Transition.notify (WF008/WF009), HookContext.notify, server /_notifications routes + OpenAPI, ServerOptions.emailOutbox
- Next step uses: GET /_notifications[?unread=true&limit], GET /_notifications/count → {unread}, POST /_notifications/:id/read (204), POST /_notifications/read-all
- Run: npx vitest run --project node packages/core/src/notify examples/purchasing/src/api.test.ts
- Decision: D-076
- Open: no email sender (user decision); step 07 split into 07a/07b

### 06b-workflow-board-bulk — done (a09ae1b)
- Has: ui/model/board.ts (BoardCard.moves, BoardViewModel.workflow, moveCard → transition), board.tsx canLand, BulkAction 'transition' + ListViewModel.transitions, Cell.tone, text board `-> states` per card
- Next step uses: transition audit entries (action 'transition', name) for notifications; `records.transition`
- Run: npx vitest run --project ui packages/ui/src/app/board.test.tsx packages/ui/src/app/list-tools.test.tsx
- Decision: D-075
- Open: calendar color_by status does not use badge tones yet

### 06a-workflow-form — done (56480d1)
- Has: DataSource.transition (HTTP, node, fake), ui/model/workflow.ts (stateBadge, StateTone), FormViewModel.state + TransitionModel.sets, form.tsx transition buttons + confirm dialog
- Next step uses: `stateBadge(def, value, lang)` for list/board badges, `source.transition(object, id, name, version)`, `transitionsFrom` for drop targets
- Run: npx vitest run --project ui packages/ui/src/app/form.test.tsx
- Decision: D-074
- Open: step 06 split into 06a/06b

## Tried and dropped
- (none)
