# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02a-filters-of-a-page
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-26-faz-29-faz-sonu.md](reports/2026-12-26-faz-29-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29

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
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | done |
| 26 | Safe and private | done |
| 27 | Ready for 0.3 | done |
| 28 | Fewer hooks | done |
| 29 | Values that stay right | done |
| 30 | Living dashboards | active |

## Phase 30 — Living dashboards

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-at-the-start](steps/faz-30/01-room-at-the-start.md) | done | 3dff6c8 |
| [02a-filters-of-a-page](steps/faz-30/02a-filters-of-a-page.md) | pending | |
| [02b-page-filters-in-the-studio](steps/faz-30/02b-page-filters-in-the-studio.md) | pending | |
| [03-a-click-narrows](steps/faz-30/03-a-click-narrows.md) | pending | |
| [04-cross-table](steps/faz-30/04-cross-table.md) | pending | |
| [05-over-time](steps/faz-30/05-over-time.md) | pending | |
| [06-colours-by-rule](steps/faz-30/06-colours-by-rule.md) | pending | |
| [07-phase-30-close](steps/faz-30/07-phase-30-close.md) | pending | |

## Latest handoff notes

### faz-30/01 — done (3dff6c8)

- There: the start is 227.6 KB (was 259), budget 232. Parts of their own: `login`, `form`, `dashboard` (with its model), `bulk-bar`, `component-block`, and `components/select.tsx` (Radix' list, only for app components).
- For the next step: `lazyPage(load, wait)` with `.ahead()`; `aheadOf(path)` and `dailyParts()` in screens.tsx; `LoadingRows` is the outline of a waiting screen. What a page's filters need belongs into the `dashboard` part (5.5 KB of 20), not into model/views.ts, which the start loads.
- Run: `pnpm -s --filter @specdesk/ui build:app && node scripts/bundle-size.mjs`
- Decision: D-291
- Found: the studio's preview took a screen for drawn while its part was still held back by React (up to 300 ms); it now asks `partsComing()`.

### faz-29/05 — done (e51a411)

- What is there: `tooFar`/`FAR_LINKS` (spec far.ts) for every path a request names; `refuseRules` (core rollups.ts) asks `checks` after a recount or a follow; `erasedHere` and the lock on the far end (copies.ts); `follow(…, erased)` hands its records to erase.ts for history and emails; `data` takes titles for ids.
- For the next step: the start is at 259.3 of 265 KB; packages by size: `node scripts/bundle-size.mjs`. `src/data/copies.test.ts` runs on PostgreSQL in the nightly.
- Run: `npx vitest run packages/core/src/data/{checks,copies,rollups}.test.ts`
- Decision: D-289, D-290 (phase 30, steps in docs/steps/faz-30).
- Open: a follow over far more than 10,000 copies is not measured; a print title does not fill `{field}`; `data` cannot delete.

### faz-29/04 — done (df4a971)

- What is there: `emailChannel(words)` (core notify.ts) with `noticeWords(model)` (cli) from `sayNotice`; SD058 warns about a `naming` two records can share; `checkDir(dir, { file })` puts errors of other files in one line; `shareModules(modules, late)` loads `@specdesk/ui` only with component views; "My work", proposals and their texts load when opened.
- For the next step: the start is at 259.3 of 265 KB; big parts still in it are `form.tsx` with comments, assignments and the table editor. A value only component views need goes into index.ts without weight for others.
- Run: `npx vitest run packages/cli/src/notice-words.test.ts packages/cli/src/mcp-write.test.ts`
- Decision: D-288. The plan of phase 30, "Living dashboards", stands in step 05.
- The keyboard walk: the phone field failed twice before 154f053 (faz-28/05) and in no nightly since; three runs here passed.
- Open: titles written in the spec or a hook have one language in emails and in the bell.

## Tried and dropped
- (none)
