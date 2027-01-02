# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 48/01c-a-hall-at-a-glance; 47/03a goes first as soon as the user says which work, who takes part and where it runs
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-02-faz-47-ara.md](reports/2027-01-02-faz-47-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46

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
| 31 | From what is there | done |
| 32 | At a glance | done |
| 33 | Live values | done |
| 34 | Rounded off | done |
| 35 | In real hands | done |
| 36 | The first hour | done |
| 37 | To the last mile | done |
| 38 | Sure by itself | done |
| 39 | Told in time | done |
| 40 | Less code for the usual | done |
| 41 | To be relied on | done |
| 42 | What the clinic missed | done |
| 43 | Moving in and moving on | done |
| 44 | Work taken over halfway | done |
| 45 | What belongs together | done |
| 46 | Nothing taken for what it is not | done |
| 47 | A pilot | waits for the user from 03a on |
| 48 | Room for code | active |

## Phase 47 — A pilot

| Step | Status | Commit |
| --- | --- | --- |
| [01a-a-role-where-it-holds](steps/faz-47/01a-a-role-where-it-holds.md) | done | fa3ed86 |
| [01b-side-by-side](steps/faz-47/01b-side-by-side.md) | done | 8ded81b |
| [02-quick-to-mend](steps/faz-47/02-quick-to-mend.md) | done | ec65cd5 |
| [02b-lines-in-one-go](steps/faz-47/02b-lines-in-one-go.md) | done | 99b3c53 |
| [02c-narrowed-picks](steps/faz-47/02c-narrowed-picks.md) | done | 82b5e5a |
| [02d-decided-from-the-list](steps/faz-47/02d-decided-from-the-list.md) | done | 1ee4ab3 |
| [02e-rates-in-percent](steps/faz-47/02e-rates-in-percent.md) | done | 786db0e |
| [02f-no-parameter-in-vain](steps/faz-47/02f-no-parameter-in-vain.md) | done | 8859fce |
| [03a-the-work](steps/faz-47/03a-the-work.md) | waits for the user | |
| [03b-moved-in](steps/faz-47/03b-moved-in.md) | pending | |
| [04-the-month](steps/faz-47/04-the-month.md) | pending | |
| [05-phase-47-close](steps/faz-47/05-phase-47-close.md) | pending | |

## Phase 48 — Room for code

| Step | Status | Commit |
| --- | --- | --- |
| [01a-what-a-view-may-do](steps/faz-48/01a-what-a-view-may-do.md) | done | bbae56e, c6f6863 |
| [01b-a-page-that-is-code](steps/faz-48/01b-a-page-that-is-code.md) | done | ea83107, bb72a5e |
| [01c-a-hall-at-a-glance](steps/faz-48/01c-a-hall-at-a-glance.md) | pending | |
| [02-a-route-of-its-own](steps/faz-48/02-a-route-of-its-own.md) | pending | |
| [03a-a-connector](steps/faz-48/03a-a-connector.md) | pending | |
| [03b-read-and-told](steps/faz-48/03b-read-and-told.md) | pending | |
| [04a-what-was-measured](steps/faz-48/04a-what-was-measured.md) | pending | |
| [04b-the-past-on-a-page](steps/faz-48/04b-the-past-on-a-page.md) | pending | |
| [05-a-promise-to-code](steps/faz-48/05-a-promise-to-code.md) | pending | |
| [06-phase-48-close](steps/faz-48/06-phase-48-close.md) | pending | |

## Latest handoff notes

### 01b-a-page-that-is-code — done (ea83107, bb72a5e)
- What is there: spec `type: component` + `component` + `window` on a page (`PageDef.full`, VW026); UI `app/window-page.tsx` (`fullPage`, `PageText`), `ComponentPage`, `app/look.ts` (`useLook`); CLI `component-build.ts` (`parts/` per page, `followComponents`), `scaffold component --page`; `examples/workshop` page `heat` with uPlot; `scripts/code-page-check.sh` in CI (image).
- For the next step: a view fills its box with `h-full`; `useRecords`, `useActions`, `<Steps>`, `useSignal`, `useLook` are all a page of code needs so far.
- Run: `npx vitest run packages/ui/src/app/component-page.test.tsx packages/cli/src/component-build.test.ts`
- Decision: D-418 (the CSP stays one for all apps; a saved component goes live in every `serve`).
- Open: over plain http an open page does not learn of new code (no service worker); new components and changed `props` wait for a start; no history of a signal until 04a.

### 01a-what-a-view-may-do — done (bbae56e, c6f6863)
- What is there: UI `app/view-records.tsx` (`useRecords`, `useRecord`, `useActions`, `Steps`, `Problems`), `app/view-host.tsx` (the questions, `writes`, filters of the page), `testing/draw-view.tsx` (`drawView`, exported as `@specdesk/ui/testing`); spec `writes` and `checkReached` (CM005); `examples/workshop/components/repairs.ts(x)` with its own test.
- For the next step: a page that is code needs the same host around its view: `ViewHostProvider` with `name`, `props`, `narrowed`.
- Run: `npx vitest run packages/ui/src/app/view-records.test.tsx examples/workshop`
- Decision: D-417; the rows of phase 47 are in the archive and the summary.
- Open: a view does not know who looks at it beyond `$user` in a query; `scaffold component` has no start for one that writes.

### 02f-no-parameter-in-vain — done (8859fce, 2dc91df)
- What is there: server `query-params.ts` (`queryGuard`, `queryParams` from `toOpenApi`), run for every route under `/api/v1` after the sign-in and before the body; code `AP010`; booleans come to the routes as `true` or `false`.
- For the next step: a new query parameter works only once its OpenAPI entry is there; routes of the studio are listed in `STUDIO`.
- Run: `npx vitest run packages/server/src/query-params.test.ts`
- Decision: D-415 (also in 0.3.x).
- Open: a wrong number (`limit=abc`) of the bell, a timeline or the proposals still counts as none.

## Tried and dropped
- (none)
