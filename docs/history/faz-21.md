# Phase 21 — People and daily use (history)

### faz-21/01 — done (6a04367)

- Has: `copyValues`, `formStart`, `copyHref`, `CopyOrigin` (ui model/views.ts); `loadFormData`/`loadFormView` take a `FormStart` ({prefill, copy}); `typing` (app/keys.ts); "Copy" on form, list row bar, key C, palette; `render --text "/<object>/new?_copy=<id|@n>"`.
- Next step uses: the `remove` path in app/form.tsx and `runBulk` (views.ts) for "Undo"; delete and `deleted_at` in core data/records.ts (~1208); sizes 257.9 / 330.2 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/node/views.test.ts packages/ui/src/app/form.test.tsx`; `node scripts/ui-smoke.mjs`
- Decision: D-223 (what a copy leaves out; no server call)
- Open: a value that is empty in the original gets the field's default in the copy, as in any new form
