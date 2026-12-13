# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-5/05-workflow-runtime
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 5 interim 2](reports/2026-12-13-faz-5-ara-2.md)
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
| [05-workflow-runtime](steps/faz-5/05-workflow-runtime.md) | pending | |
| [06-workflow-ui](steps/faz-5/06-workflow-ui.md) | pending | |
| [07-notifications](steps/faz-5/07-notifications.md) | pending | |
| [08-scheduled-jobs](steps/faz-5/08-scheduled-jobs.md) | pending | |
| [09-logic-e2e](steps/faz-5/09-logic-e2e.md) | pending | |
| [10-faz-6-plani](steps/faz-5/10-faz-6-plani.md) | pending | |

## Latest handoff notes

### 04-workflow-spec — done (9548554)
- Has: spec/src/workflow.ts (checkWorkflow, canonicalWorkflow), schema.ts workflowSchema/transitionSchema, model.ts Workflow/Transition, codes WF001–WF007, summary.ts workflowSummary (`specdesk schema workflow`), expr `$user` variables
- Next step uses: `ObjectDef.workflow` ({field, initial, final, transitions[{name, label, from[], to, roles[], if?, require?, set?, hook?}]}); evaluate set/if with env.get('$user')
- Run: npx vitest run --project node packages/spec/src/load.test.ts
- Decision: D-072
- Open: examples/purchasing has PR and PO workflows; nothing runs them yet (05)

### 03b-hook-runtime — done (7954df3)
- Has: core/src/hooks (types: HookContext, HookFailure, HookError; load: loadHooks), records.ts runHooks in insert/update/remove; server errors HookFailure→422, HookError→500 AP501; serve loads hooks
- Next step uses: `createRecordService(db, model, { hooks })`, `ctx.records`, `ctx.fail(field, code, msg)`, `loadHooks(appDir, model)`
- Run: npx vitest run --project node packages/core/src/hooks examples/purchasing/src/api.test.ts
- Decision: D-071 (hook order, system writes in the same transaction, error mapping)
- Open: e2e global-setup does not load hooks

### 03a-hook-spec — done (1e42edf)
- Has: spec schema HOOK_EVENTS/HookEvent + object `hooks`; model ObjectDef.hooks (arrays); load.ts exportsOf/checkHooks (HK001), fs.ts reads hooks/*.ts; summary hooks line (2181 bytes, 19 left); examples hooks/purchase_order.ts (check_dates) + hooks/tsconfig.json in the root build
- Next step uses: `ObjectDef.hooks[event]` names; hook file path `<app>/hooks/<object>.ts` or `_shared.ts`; the example's local `Ctx` type gets replaced by core's HookContext in 03b
- Run: npx vitest run --project node packages/spec/src/load.test.ts -t hooks
- Decision: D-070
- Open: hooks are not run yet (03b); schema summary nearly full — new lines must replace old text

## Tried and dropped
- (none)
