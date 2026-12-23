# Phase 21 — Everyday records (history)

### faz-21/01 — done (6a04367)

- Has: `copyValues`, `formStart`, `copyHref`, `CopyOrigin` (ui model/views.ts); `loadFormData`/`loadFormView` take a `FormStart` ({prefill, copy}); `typing` (app/keys.ts); "Copy" on form, list row bar, key C, palette; `render --text "/<object>/new?_copy=<id|@n>"`.
- Next step uses: the `remove` path in app/form.tsx and `runBulk` (views.ts) for "Undo"; delete and `deleted_at` in core data/records.ts (~1208); sizes 257.9 / 330.2 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/node/views.test.ts packages/ui/src/app/form.test.tsx`; `node scripts/ui-smoke.mjs`
- Decision: D-223 (what a copy leaves out; no server call)
- Open: a value that is empty in the original gets the field's default in the copy, as in any new form

### faz-21/01b — done (0fd1d37)

- Has: accent sidebar (packages/spec/src/theme.ts `navTokens`, `theme.sidebar: light`), `sd-card`/`sd-raised`/`sd-solid`/`shadow-pop` in tokens.css, `BrandMark` (components/logo.tsx), account at the foot of the menu (shell.tsx), two-part sign-in (auth-page.tsx)
- Next step uses: `sd-card` for every surface, tones of statuses (`tone` in the model), form.tsx header, list.tsx, kanban cards
- Run: `node scripts/ui-visual.mjs` (pictures in visual-out/)
- Decision: D-224
- Open: 332 of 340 KB used, so 01c and 01d have about 8 KB; the user has yet to say whether the direction is right
