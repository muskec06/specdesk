# Phase 5 — history

Old handoff notes moved out of STATUS.md.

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
| [09-logic-e2e](steps/faz-5/09-logic-e2e.md) | done | e672b10 |
| [10-faz-6-plani](steps/faz-5/10-faz-6-plani.md) | done | 3807e2a |

### 01-expression-language — done (b837317)
- Has: packages/spec/src/expr.ts (parseExpr, checkExpr, evaluate, exprRefs, exprTypeOf, toDec/decText/roundDec, plainValue, ExprError) exported from @specdesk/spec and /browser; load.ts checkComputed (EX001–EX006, cycles); schema summary line (2124 bytes, renamed_from moved to common keys)
- Next step uses: `checkExpr(parseExpr(text), scope)` must run before `evaluate(e, {get, rows, now})` (it types refs); `plainValue(v, field.scale)` for storage; deps via `exprRefs` (`table.field` for child refs)
- Run: npx vitest run --project node packages/spec/src/expr.test.ts
- Decision: D-065 (null, empty-table and division semantics)
- Open: computed values are still not stored (02); no dependency-order helper yet (02 builds it from exprRefs)

### 02a-computed-fields-stored — done (3717ede)
- Has: core data/compute.ts (computePlan, computeRows, computeTop, hasComputed, placesOf); records.ts `withComputed` in insert and update (update now builds its SET inside the transaction after reading `before`)
- Next step uses: fetch must fill values before `withComputed` runs (records.ts insert/update); `placesOf(field)` for UI preview rounding (02c)
- Run: npx vitest run --project node packages/core/src/data/compute.test.ts
- Decision: D-066 (stored, rounded per field: money 2 places)
- Open: rows of other objects are not recomputed when an expression changes (02c backfill); goldens now show totals

### 02b-fetch-and-link-filters — done (a0f27ae)
- Has: spec `fetch` key (schema, model, load.ts checkFetch, SD045, summary 2183 bytes); core records.ts fillFetched + link filter check in checkLinks (DV013); validate.ts LinkRef.filter, required skipped for fetch fields; examples: PO line price and PR line estimated_price fetch item.last_price
- Next step uses: `Field.fetch` for fetch-on-pick in the UI form (02c); compute plan in core/data/compute.ts for the live preview
- Run: npx vitest run --project node packages/core/src/data/compute.test.ts
- Decision: D-067
- Open: no API-level test for DV013 (core covers it); schema summary has 17 bytes left

### 02c-computed-in-ui — done (ae04340)
- Has: spec/src/compute.ts (moved from core; core/data/compute.ts re-exports), ui model/views.ts formView live computed values (`FormField.computed`), app/form.tsx fetchFor + table rows from the view model; render `Label = value`
- Next step uses: `computePlan(def)` / `computeRows` / `computeTop` for backfill in batches (02d); physical schema in core/schema/physical.ts
- Run: npx vitest run --project ui packages/ui/src/app/editors.test.tsx
- Decision: D-068
- Open: no top-level fetch in the example (only child rows); a failed fetch read in the UI is silent

### 02d-computed-backfill — done (9705676)
- Has: physical.ts Column.computed; migrate/diff.ts recompute ops (MigrationOp.recompute, summary `= recompute <object> (...)`), MG011; migrate/recompute.ts recomputeObject; applyMigration opts.model (passed by cli db/serve/render and ui e2e setup)
- Next step uses: hooks run inside records.ts insert/update transactions — after fetch + compute, before the write (03)
- Run: npx vitest run --project node packages/core/src/migrate/migrate.test.ts
- Decision: D-069
- Open: existing databases get a one-time recompute of all computed fields on the next apply (snapshots had no expressions)

### 03a-hook-spec — done (1e42edf)
- Has: spec schema HOOK_EVENTS/HookEvent + object `hooks`; model ObjectDef.hooks (arrays); load.ts exportsOf/checkHooks (HK001), fs.ts reads hooks/*.ts; summary hooks line (2181 bytes, 19 left); examples hooks/purchase_order.ts (check_dates) + hooks/tsconfig.json in the root build
- Next step uses: `ObjectDef.hooks[event]` names; hook file path `<app>/hooks/<object>.ts` or `_shared.ts`; the example's local `Ctx` type gets replaced by core's HookContext in 03b
- Run: npx vitest run --project node packages/spec/src/load.test.ts -t hooks
- Decision: D-070
- Open: hooks are not run yet (03b); schema summary nearly full — new lines must replace old text

### 03b-hook-runtime — done (7954df3)
- Has: core/src/hooks (types: HookContext, HookFailure, HookError; load: loadHooks), records.ts runHooks in insert/update/remove; server errors HookFailure→422, HookError→500 AP501; serve loads hooks
- Next step uses: `createRecordService(db, model, { hooks })`, `ctx.records`, `ctx.fail(field, code, msg)`, `loadHooks(appDir, model)`
- Run: npx vitest run --project node packages/core/src/hooks examples/purchasing/src/api.test.ts
- Decision: D-071 (hook order, system writes in the same transaction, error mapping)
- Open: e2e global-setup does not load hooks

### 04-workflow-spec — done (9548554)
- Has: spec/src/workflow.ts (checkWorkflow, canonicalWorkflow), schema.ts workflowSchema/transitionSchema, model.ts Workflow/Transition, codes WF001–WF007, summary.ts workflowSummary (`specdesk schema workflow`), expr `$user` variables
- Next step uses: `ObjectDef.workflow` ({field, initial, final, transitions[{name, label, from[], to, roles[], if?, require?, set?, hook?}]}); evaluate set/if with env.get('$user')
- Run: npx vitest run --project node packages/spec/src/load.test.ts
- Decision: D-072
- Open: examples/purchasing has PR and PO workflows; nothing runs them yet (05)

### 05-workflow-runtime — done (31f2e1a)
- Has: spec/src/transitions.ts (transitionBlockers, transitionsFrom, transitionValues), core records.transition/transitions + save(), DV014–DV017, DA007, audit `transition` column; server POST /:object/:id/_transition/:name, GET /:object/:id/_transitions, OpenAPI; FormViewModel.transitions; text `transitions:` line
- Next step uses: `vm.transitions` [{name, label, to, allowed, reason}], API transition routes (version in body or If-Match)
- Run: npx vitest run --project node packages/core/src/data/transitions.test.ts examples/purchasing/src/api.test.ts
- Decision: D-073
- Open: UI buttons (06); hooks via ctx.records cannot run transitions yet

### 06a-workflow-form — done (56480d1)
- Has: DataSource.transition (HTTP, node, fake), ui/model/workflow.ts (stateBadge, StateTone), FormViewModel.state + TransitionModel.sets, form.tsx transition buttons + confirm dialog
- Next step uses: `stateBadge(def, value, lang)` for list/board badges, `source.transition(object, id, name, version)`, `transitionsFrom` for drop targets
- Run: npx vitest run --project ui packages/ui/src/app/form.test.tsx
- Decision: D-074
- Open: step 06 split into 06a/06b

### 06b-workflow-board-bulk — done (a09ae1b)
- Has: ui/model/board.ts (BoardCard.moves, BoardViewModel.workflow, moveCard → transition), board.tsx canLand, BulkAction 'transition' + ListViewModel.transitions, Cell.tone, text board `-> states` per card
- Next step uses: transition audit entries (action 'transition', name) for notifications; `records.transition`
- Run: npx vitest run --project ui packages/ui/src/app/board.test.tsx packages/ui/src/app/list-tools.test.tsx
- Decision: D-075
- Open: calendar color_by status does not use badge tones yet

### 07a-notifications-core — done (e74e0a8)
- Has: core/src/notify (createNotifier, inAppChannel, emailOutboxChannel, membersWithRole, fillTitle; createInbox list/unread/markRead/markAllRead), sd_core.notifications + outbox, Transition.notify (WF008/WF009), HookContext.notify, server /_notifications routes + OpenAPI, ServerOptions.emailOutbox
- Next step uses: GET /_notifications[?unread=true&limit], GET /_notifications/count → {unread}, POST /_notifications/:id/read (204), POST /_notifications/read-all
- Run: npx vitest run --project node packages/core/src/notify examples/purchasing/src/api.test.ts
- Decision: D-076
- Open: no email sender (user decision); step 07 split into 07a/07b

### 07b-notifications-ui — done (1c51567)
- Has: ui/app/bell.tsx (Bell, INBOX_POLL_MS), ui/model/inbox.ts (inboxView, loadInbox), DataSource notifications/unreadCount/markRead/markAllRead (HTTP, node, fake), text renderInbox, cli route /_inbox (+ sample notifications)
- Next step uses: `createNotifier`/`inAppChannel` from core for job results; records service for job writes
- Run: npx vitest run --project ui packages/ui/src/app/bell.test.tsx
- Decision: D-077
- Open: none

### 08-scheduled-jobs — done (336c6a0)
- Has: spec/src/cron.ts (parseCron, nextRun), AppDef.jobs (JB001/JB002), core/src/jobs (createJobRunner tick/run/start/stop, loadJobs, JobContext), sd_core.jobs + job_runs, cli jobs.ts (list/run), serve starts the runner; examples hooks/_jobs.ts flag_overdue
- Next step uses: `createJobRunner({db, model, jobs, clock})`, `records.transition`, inbox API for the end-to-end logic scenario
- Run: npx vitest run --project node packages/core/src/jobs packages/cli/src/jobs.test.ts
- Decision: D-078
- Open: missed runs are not replayed; job runs have no API/UI yet

### 09-logic-e2e — done (e672b10)
- Has: ui-e2e `purchasing logic over HTTP` (request submit with fetched price → approver bell + approve → buyer order with computed totals → board approve/send); e2e server now loads hooks and seeds item H-1 with a last price; api.test `keeps hooks and transitions fast`; ui-smoke steps 7–9 (transition, bell, approval)
- Measured: `render --text` po-form 727 B, pr-form 648 B (with transitions line); PGlite avg save with 2 hooks 8.6 ms, transition with notify 7.8 ms
- Next step uses: Phase 5 is feature-complete; plan Phase 6 from PROJECT.md
- Run: pnpm -s exec vitest run --project ui-e2e; node scripts/ui-smoke.mjs (after build + build:app)
- Decision: D-079 (logic e2e in the flow file, 500 ms budgets)
- Open: no email sender; missed job runs not replayed; no job run UI; calendar color_by ignores badge tones

### 10-faz-6-plani — done (3807e2a)
- Has: docs/steps/faz-6/01..08; D-080 (eval harness), D-081 (MCP over stdio); phase report docs/reports/2026-12-13-faz-5-faz-sonu.md; Phase 5 table + notes in docs/history/faz-5.md
- Next step uses: CLI functions behind `schema`, `check`, `render --text` (packages/cli/src) to wrap as MCP tools
- Run: pnpm -s specdesk check examples/purchasing
- Decision: D-080, D-081; faz-6/07 (model baseline) is blocked until the user picks a model provider and budget
- Open: email sender, missed job runs, job run UI (later phases)
