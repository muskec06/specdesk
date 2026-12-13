# Phase 5 / 03 — Hook API

**Goal:** Business logic in TypeScript, bound to the spec by name (D-064).

**Tasks**
- Spec: `hooks: { before_save: [name], after_save: [...], before_delete: [...], after_delete: [...] }` per object; names resolve to exports of `hooks/<object>.ts` (or `hooks/_shared.ts`); check codes HK001… for missing files/exports (static scan of `export function`).
- `@specdesk/core` exports `HookContext` (user, roles, tenantId, now, `records` scoped to the same transaction and permissions-free, `fail(field, code, message)`), hook signature `(ctx, doc, prev?) => void | Promise<void>`.
- Loader: Node's built-in type stripping (erasable TypeScript only, no build step); hooks run inside the save transaction; a thrown `fail` becomes a 422 with the field; other errors → 500 with hook name, no stack in the response.
- examples/purchasing: `hooks/purchase_order.ts` (needed_by not before order date; last_price update on items after save).
- `specdesk explain hooks` prints the contract in a few lines.

**Done when:** Unit + API tests for each event, failure and transaction rollback; check codes tested; push.

**Out of scope:** Transitions (04–06), scheduled hooks (08).
