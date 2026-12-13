# Phase 5 / 03b — Hook runtime

**Goal:** Hooks run inside the save transaction with a small, typed context (D-064).

**Tasks**
- `@specdesk/core` exports `HookContext` (tenantId, userId, roles, now, object, event, `records` = record service on the same transaction with full access, `fail(field, code, message)`) and `HookFn = (ctx, doc, prev?) => void | Promise<void>`.
- core `loadHooks(dir, model)`: imports hooks/<object>.ts and hooks/_shared.ts with Node's type stripping; the record service takes the resolved hooks.
- Order on save: validate → links/filters → fetch → compute → before_save (may change fields; recompute) → write → after_save; delete: before_delete → delete → after_delete. `fail` → 422 at the field with the hook's code; other errors → 500 naming the hook, no stack.
- `specdesk serve`/`db` load hooks; examples: delivery date not before order date; after_save updates items' last_price.

**Done when:** Core + API tests for each event, fail, rollback; push.

**Out of scope:** Transition hooks (05), scheduled hooks (08).
