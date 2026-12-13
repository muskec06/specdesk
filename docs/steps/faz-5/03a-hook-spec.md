# Phase 5 / 03a — Hook spec and static check

**Goal:** Objects name their hooks in the spec, and `specdesk check` proves every name exists (D-064).

**Tasks**
- Object spec `hooks: { before_save | after_save | before_delete | after_delete: name | [names] }`.
- The loader reads `hooks/*.ts` as text and scans its exports (`export [async] function`, `export const`); HK001 for a name that is not exported by hooks/<object>.ts or hooks/_shared.ts (did-you-mean or a one-line stub as hint); `explain HK001` documents the hook contract.
- Canonical model keeps hooks as arrays per event; schema summary lists the key (size limit kept).
- examples/purchasing: hooks/purchase_order.ts with typed stubs used by 03b.

**Done when:** Loader tests (found, missing, shared, array form); canonical golden; push.

**Out of scope:** Running hooks (03b).
