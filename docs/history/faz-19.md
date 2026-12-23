# Phase 19 — older handoff notes

### faz-19/01-leftovers — done (3fbaf3d)
- Has: ui `model/keeping.ts` (`inTime`, `SLOW`, `CHECK`), `NOT_KEPT` in source.ts shown by `ErrorState`, `dropReads` of the HTTP source, `model/measure-label.ts`, link buttons on hover in table cells, `assets/icon.png` in the three examples; ESLint refuses `addEventListener` inside `useEffect`
- Next step uses: the studio editors `packages/ui/src/model/*-editor.ts` (`TYPE_SETTINGS` in object-editor.ts) and the schemas in packages/spec/src/schema.ts; `theme.icon` has a field already, `icon`, `tone`, `sample`, `offline` have none
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/model/keeping.test.ts`
- Decision: D-208 (slow is not offline: the server is asked first)
- Open: a write on a network that hangs still waits for the browser; components that load after 10 s are missing until a reload; the icons were not seen on a real iPhone
