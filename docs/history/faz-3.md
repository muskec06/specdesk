# Phase 3 — handoff notes (archived)

### 01-ui-package — done (88d0359)
- Has: packages/ui — styles/tokens.css (CSS vars + Tailwind `@theme inline`), i18n.ts (`t`, `label`, `Lang`), components/ (button, fields, feedback, overlays), gallery.tsx (Vite entry, `build:app` → dist-app)
- Next step uses: `label(text, lang)` for spec labels; ui tsconfig references only spec — add `../core` reference for the record-service adapter
- Run: `pnpm -s exec vitest run --project ui`
- Decision: none new (D-041 applied); Vitest `projects` node + ui (jsdom, setup polyfills for Radix)
- Open: import user-event as `{ userEvent }` (NodeNext types)
