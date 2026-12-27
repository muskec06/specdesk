# faz-30: handoff notes

### faz-30/01 — done (3dff6c8)

- There: the start is 227.6 KB (was 259), budget 232. Parts of their own: `login`, `form`, `dashboard` (with its model), `bulk-bar`, `component-block`, and `components/select.tsx` (Radix' list, only for app components).
- For the next step: `lazyPage(load, wait)` with `.ahead()`; `aheadOf(path)` and `dailyParts()` in screens.tsx; `LoadingRows` is the outline of a waiting screen. What a page's filters need belongs into the `dashboard` part (5.5 KB of 20), not into model/views.ts, which the start loads.
- Run: `pnpm -s --filter @specdesk/ui build:app && node scripts/bundle-size.mjs`
- Decision: D-291
- Found: the studio's preview took a screen for drawn while its part was still held back by React (up to 300 ms); it now asks `partsComing()`.
