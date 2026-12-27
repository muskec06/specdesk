# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06c-bars-lying-and-side-by-side
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-27-faz-31-ara.md](reports/2026-12-27-faz-31-ara.md)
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
| [06c-bars-lying-and-side-by-side](steps/faz-31/06c-bars-lying-and-side-by-side.md) | pending | |
| [07-notice-at-a-limit](steps/faz-31/07-notice-at-a-limit.md) | pending | |
| [08-codes-on-records](steps/faz-31/08-codes-on-records.md) | pending | |
| [09-phase-31-close](steps/faz-31/09-phase-31-close.md) | pending | |

## Latest handoff notes

### faz-31/06b — done (54f349a)

- What: `ui/src/model/picks.ts` (`openOf`, `openedPage`, `insideOf`, `around`, `chooseOpen`), `page-filters.ts` (`followFilters` takes the opened period and the chosen part and intersects their days), `Depth` in `ui/src/app/dashboard.tsx`; `ChartModel.inside`/`opened`.
- For the next step: a new chart form gets click, keys and opening from `useParts` and `ChartModel`; draw it in a file of its own like `stack-chart.tsx`.
- Run: `npx vitest run packages/ui/src/node/open-period.test.ts packages/ui/src/app/picks.test.tsx`
- Decision: D-308; step 06c (lying bars, bars side by side) is new, asked for by the user; funnel, scatter chart and components that edit are Phase 32 candidates
- Open: the start bundle has 0.2 KB left: `yearChart` in `dashboard.ts` can go into a part of its own.

### faz-31/06a — done (a5b8974)

- What: `stack` on bar and line charts of pages: `core/src/data/aggregate.ts` (`stack`, `STACK_PARTS`), the ranking in `records.ts` (`aggregate`), `ui/src/model/stacks.ts` (`folded`, `withParts`), `ui/src/app/stack-chart.tsx`; both load with a page that has such a chart.
- For the next step: `ChartModel.stack`/`points[].parts`; `useParts` in `charts.tsx` is the click and the keys of every chart; `picks.ts` holds the address (`_pick=order.order_date@month:2027-05-01`, `showsPick`). Plan for 06b: the opened period in an address key of its own, beside `_pick`; a week at the edge of a month counts only its days in that month.
- Run: `npx vitest run packages/ui/src/node/stacks.test.ts packages/core/src/data/aggregate.test.ts`
- Decision: D-307; step 06 is split into 06a and 06b
- Open: the start bundle has 0.3 KB left, so 06b goes into a part of its own; charts of reports have no stack.

### faz-31/05 — done (f01d872)

- What: `packages/spec/src/pattern.ts` (`parsePattern`, `fits`, `patternSample`; own matcher, reads a text once), `pattern-check.ts` (SD059, SD060); DV030 in `core/src/data/validate.ts`, DA014 at a group, `core/src/migrate/taken.ts` (`countTaken`, MG013); studio `unique-editor.tsx`; the matcher comes to the browser with a form that has a pattern (`ui/src/model/patterns.ts`).
- For the next step: nothing new to know; the spec summary has a limit of 5760 characters, the start bundle 0.3 KB and the studio 0.7 KB left.
- Run: `npx vitest run packages/spec/src/pattern.test.ts packages/core/src/data/stricter.test.ts` (with `SPECDESK_TEST_DATABASE_URL` for real writers at once)
- Decision: D-306. Candidates for Phase 32 stand in docs/PROJECT.md; 31/07 has a time, a margin and silence for its notices.
- Open: the fields table of the studio is wider than its card below 1280 px (from before); erased texts do not fit a pattern, on purpose.

## Tried and dropped
- (none)
