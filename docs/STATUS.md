# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 09-phase-31-close
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-27-faz-31-ara-2.md](reports/2026-12-27-faz-31-ara-2.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30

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
| 30 | Living dashboards | done |
| 31 | From what is there | active |

## Phase 31 — From what is there

| Step | Status | Commit |
| --- | --- | --- |
| [01-spec-from-a-database](steps/faz-31/01-spec-from-a-database.md) | done | 981a3d7 |
| [02-its-rows](steps/faz-31/02-its-rows.md) | done | e09f726 |
| [03-editing-in-the-list](steps/faz-31/03-editing-in-the-list.md) | done | 87f365b |
| [04-totals-under-a-list](steps/faz-31/04-totals-under-a-list.md) | done | 64687f4 |
| [05-stricter-fields](steps/faz-31/05-stricter-fields.md) | done | 8e2547a |
| [06a-stacked-charts](steps/faz-31/06a-stacked-charts.md) | done | 737ec58 |
| [06b-from-a-year-to-its-months](steps/faz-31/06b-from-a-year-to-its-months.md) | done | 54f349a |
| [06c-bars-lying-and-side-by-side](steps/faz-31/06c-bars-lying-and-side-by-side.md) | done | 8329d87 |
| [07a-notice-at-a-limit](steps/faz-31/07a-notice-at-a-limit.md) | done | 2b3b20a |
| [07b-open-notices](steps/faz-31/07b-open-notices.md) | done | 28678ce |
| [08-codes-on-records](steps/faz-31/08-codes-on-records.md) | done | 6fcdb4f |
| [09-phase-31-close](steps/faz-31/09-phase-31-close.md) | pending | |

## Latest handoff notes

### faz-31/08 — done (6fcdb4f)

- What: `ui/src/model/code128.ts`, `codes.ts` (`recordCode`, `codeShape`, `codeSize`), `app/code-picture.tsx`, `app/code-choice.tsx` (studio), `spec/src/code-check.ts` (SD061, VW021); codes in `node/pdf.ts`; Enter of a scanner in `app/palette.tsx`; `scripts/ui-codes.mjs` (nightly) prints a label and reads it with ZXing.
- For the next step: view models carry a code as `drawn` (`.code` is that of an error); schema texts are at 5748 of 5760 and 4436 of 4440; start bundle 231.7 of 232 KB, studio 99.8 of 100.
- Run: `npx vitest run packages/ui/src/model/codes.test.ts packages/spec/src/code-check.test.ts && node scripts/ui-codes.mjs`
- Decision: D-312
- Open: no paper sizes for labels and no sheet of many labels; ZXing's own search misses about one QR code in ten at one size (its own codes too), so the check tries five sizes; not tried with a real phone or printer.

### faz-31/07b — done (28678ce)

- What: `core/src/data/open-watches.ts` (`createOpenWatches`: `list`, `mine`, `silence`), `spec/src/watch-access.ts` (`watchBlocked`), `GET /_watches`, `PUT|DELETE /_watches/:id/silence`, `watches` in `GET /_work`; `ui/src/model/watch-texts.ts` (`watchModels`), `app/watches.tsx` (My work, report), `app/watch-editor.tsx`. Platform schema 33.
- For the next step: texts used only by screens loaded later belong in `i18n-more.ts`; those of comments, assignments, bulk edit and sending moved there, so the start bundle has 0.6 KB again (231.4 of 232). Studio 99.5 of 100.
- Run: `npx vitest run packages/server/src/watches.test.ts packages/cli/src/watches.test.ts packages/ui/src/app/watches.test.tsx`
- Decision: D-311
- Open: the value listed is that of the last look, up to ten minutes old; a silence is for one row, not a whole report

### faz-31/07a — done (2b3b20a)

- What: `spec/src/watch.ts` (`watchStep`), `checkWatches` in `load.ts` (VW020), `core/src/data/watches.ts` (`lookAtWatches`, job `sd:watches` every ten minutes, table `sd_core.watches`, schema 32), words in `ui/src/model/watch-notice.ts`.
- For the next step: open rows are `closed_at IS NULL AND tone IS NOT NULL`, with `opened_at`, `value` and `key` (JSON of the group keys); a row without a tone only waits for `for`. Silence needs columns of its own and a second notice when it ends.
- Run: `npx vitest run packages/cli/src/watches.test.ts packages/spec/src/watch.test.ts`
- Decision: D-310; every notice goes by email too when mail is set up, as all others do, so there is no setting for it
- Open: tiles have no marks and no `watch`; an item without any movement has no row and tells nobody; the studio keeps `watch` but has no field for it (07b).

## Tried and dropped
- (none)
