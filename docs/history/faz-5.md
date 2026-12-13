# Phase 5 — history

Old handoff notes moved out of STATUS.md.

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
