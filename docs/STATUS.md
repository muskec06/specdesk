# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05a-fewer-steps
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-20-ara.md](reports/2026-12-23-faz-20-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19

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
| 20 | People and daily use | active |

## Phase 20 — People and daily use

| Step | Status | Commit |
| --- | --- | --- |
| [01-order-and-leftovers](steps/faz-20/01-order-and-leftovers.md) | done | 7167613 |
| [02a-people-api](steps/faz-20/02a-people-api.md) | done | 0451018 |
| [02b-people-screen](steps/faz-20/02b-people-screen.md) | done | 0907bbe |
| [03-as-a-role](steps/faz-20/03-as-a-role.md) | done | 8af4037 |
| [04-several-choices](steps/faz-20/04-several-choices.md) | done | 81c9f3c |
| [05a-fewer-steps](steps/faz-20/05a-fewer-steps.md) | pending | |
| [05b-pickers](steps/faz-20/05b-pickers.md) | pending | |
| [06-phase-20-close](steps/faz-20/06-phase-20-close.md) | pending | |

## Latest handoff notes

### faz-20/04 — done (81c9f3c)

- Has: field type `multiselect` (jsonb list, `[has]=a,b`, SD049) through spec, migration (text with commas splits), import, export, OpenAPI, forms, lists, boards, filter bar and studio; the helpdesk article tags use it. Fixed on the way: `multiple` attachments could not be written on PostgreSQL (`stored` in data/records.ts).
- Next step uses: `Picks` (ui components/picks.tsx: checkbox group, also behind `RolePicks`), `CellText` with `cell.badges`.
- Run: `npx vitest run packages/core/src/data/multiselect.test.ts` (nightly also on PostgreSQL).
- Decision: D-217.
- Open: the UI is 338.5 of 340 KB gzip in total, so 20/05 has to trim first. Tests leave folders in the temp directory (42 GB after many runs in one container).

### faz-20/03-as-a-role — done (8af4037)

- Has: `roles` on menu groups and pages (spec views.ts, applied in `modelFor`, links to closed pages go too), warning VW017 (page nobody finds), `preview(path, ops, route, as)`, `createObject(name, fields, access)` (cli scaffold.ts `ObjectAccess`), MCP `data` `as`, ui app/role-picks.tsx (`RolePicks`)
- Next step uses: `useSpecRoles()` (app/studio-draft.tsx: the roles as saved, not only as applied); `RolePicks` as a pattern for ticking several choices
- Run: `npx vitest run packages/spec/src/shown-to.test.ts packages/cli/src/studio.test.ts`; `node scripts/ui-studio.mjs` (128 actions)
- Decision: D-216; UI tests wait up to 4 s for an element (a loaded machine failed at 1 s)
- Open: 337.9 of 340 KB of UI code used, so step 04 must trim or decide a new budget; a page's `roles` hide it, records stay guarded by permissions only

### faz-20/02b-people-screen — done (0907bbe)

- Has: ui app/people.tsx (`PeoplePage`), app/set-password.tsx, app/auth-page.tsx (`AuthPage`, `useBrand`: the card before sign-in), model/people.ts (`peopleView`, `personHistory`, `peopleError`), `renderPeople`; login has "Forgot password?"; `lazyPage` also works before sign-in and passes props
- Next step uses: `AppSource.people`, `members(true)` (with deactivated), `AppState.reload()` (user, roles, spec again); `fakeSource({ people })`
- Run: `node scripts/ui-studio.mjs` (adds its people in the app; screenshots in studio-out/)
- Decision: none lasting; choosing a password signs out whoever was signed in in that browser, then asks for a sign-in
- Open: the UI bundle total is 337.2 of 340 KB, so the next screens need room (or a new budget); the people screen is off in the demo, its phone layout is checked in ui-studio.mjs

## Tried and dropped
- (none)
