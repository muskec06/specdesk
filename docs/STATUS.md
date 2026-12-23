# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02-studio-gaps
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-22-faz-18-faz-sonu.md](reports/2026-12-22-faz-18-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | done |
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | active |

## Phase 19 — Studio

| Step | Status | Commit |
| --- | --- | --- |
| [01-leftovers](steps/faz-19/01-leftovers.md) | done | 3fbaf3d |
| [02-studio-gaps](steps/faz-19/02-studio-gaps.md) | pending | |
| [03a-rules-and-tables](steps/faz-19/03a-rules-and-tables.md) | pending | |
| [03b-views-and-filters](steps/faz-19/03b-views-and-filters.md) | pending | |
| [04-build-in-studio](steps/faz-19/04-build-in-studio.md) | pending | |
| [05-agent-eval](steps/faz-19/05-agent-eval.md) | pending | |
| [06-phase-19-close](steps/faz-19/06-phase-19-close.md) | pending | |

## Latest handoff notes

### faz-19/01-leftovers — done (3fbaf3d)
- Has: ui `model/keeping.ts` (`inTime`, `SLOW`, `CHECK`), `NOT_KEPT` in source.ts shown by `ErrorState`, `dropReads` of the HTTP source, `model/measure-label.ts`, link buttons on hover in table cells, `assets/icon.png` in the three examples; ESLint refuses `addEventListener` inside `useEffect`
- Next step uses: the studio editors `packages/ui/src/model/*-editor.ts` (`TYPE_SETTINGS` in object-editor.ts) and the schemas in packages/spec/src/schema.ts; `theme.icon` has a field already, `icon`, `tone`, `sample`, `offline` have none
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/model/keeping.test.ts`
- Decision: D-208 (slow is not offline: the server is asked first)
- Open: a write on a network that hangs still waits for the browser; components that load after 10 s are missing until a reload; the icons were not seen on a real iPhone

### faz-18/06-phase-18-close — done (0e25afa)
- Has: docs/reports/2026-12-22-faz-18-faz-sonu.md, docs/steps/faz-19/01–06, roadmap in PROJECT.md; nightly 51168754712 on 25057a9 green, 5 of 5 jobs
- Next step uses: the list in docs/steps/faz-19/01-leftovers.md; `model/keeping.ts` (`read`) for the weak network, `theme.icon` for the PNG icons
- Run: `node scripts/ui-phone.mjs`, `node scripts/ui-offline.mjs` (after build and build:app)
- Decision: D-207 (Phase 19 is the studio; offline writes stay out)
- Open: nobody tried a real phone yet; the release answers in docs/RELEASE.md are the user's

### faz-18/05-offline-reading — done (a9cd871)
- Has: ui `model/keeping.ts` (`keepingSource` around the HTTP source, `readOnlyModel`), `model/keep-store.ts` (IndexedDB and memory), `OfflineBanner`/`useOffline` in `app/offline.tsx`; spec `offline: true | {days}` → `app.offline.days`; docs/site/offline.md; the helpdesk example uses it
- Next step uses: phase close: report, Phase 19 plan; nightly runs ui-phone and ui-offline for the first time
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/model/keeping.test.ts packages/ui/src/app/offline.test.tsx`
- Decision: D-206 (opt-in, one owner, read rights only while offline, not encrypted and documented)
- Open: a request that hangs on a very weak network waits for the browser's own timeout before the kept answer shows; files and pictures are not kept; a part never opened shows a plain error; no studio field for `offline`; offline writes undecided

## Tried and dropped
- (none)
