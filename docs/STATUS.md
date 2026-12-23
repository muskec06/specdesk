# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03-as-a-role
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-19-faz-sonu.md](reports/2026-12-23-faz-19-faz-sonu.md)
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
| [03-as-a-role](steps/faz-20/03-as-a-role.md) | pending | |
| [04-several-choices](steps/faz-20/04-several-choices.md) | pending | |
| [05-fewer-steps](steps/faz-20/05-fewer-steps.md) | pending | |
| [06-phase-20-close](steps/faz-20/06-phase-20-close.md) | pending | |

## Latest handoff notes

### faz-20/02b-people-screen — done (0907bbe)

- Has: ui app/people.tsx (`PeoplePage`), app/set-password.tsx, app/auth-page.tsx (`AuthPage`, `useBrand`: the card before sign-in), model/people.ts (`peopleView`, `personHistory`, `peopleError`), `renderPeople`; login has "Forgot password?"; `lazyPage` also works before sign-in and passes props
- Next step uses: `AppSource.people`, `members(true)` (with deactivated), `AppState.reload()` (user, roles, spec again); `fakeSource({ people })`
- Run: `node scripts/ui-studio.mjs` (adds its people in the app; screenshots in studio-out/)
- Decision: none lasting; choosing a password signs out whoever was signed in in that browser, then asks for a sign-in
- Open: the UI bundle total is 337.2 of 340 KB, so the next screens need room (or a new budget); the people screen is off in the demo, its phone layout is checked in ui-studio.mjs

### faz-20/02a-people-api — done (0451018)

- Has: core `createPeople` (platform/people.ts: `list`, `add`, `update`, `link`, `forgot`, `openLink`, `setPassword`, `history`), server people.ts (`/_admin/people*`, `/_auth/forgot|link|password`), `memberships.active` and `password_links` (platform schema 12), streams follow their token at each heartbeat, docs/site/people.md
- Next step uses: `GET /_admin/people` → `{data, roles}`; `add` → `{person, link?: {sent, path?, expires_at}}`; `_brand.forgot`; `_auth/members?all=true`; the integrations screen as the pattern (render.ts:314 for its text form)
- Run: `npx vitest run packages/server/src/people.test.ts` (also on PostgreSQL with `SPECDESK_TEST_DATABASE_URL`)
- Decision: D-215; step 02 split into 02a and 02b
- Open: the page `/set-password` that links point to comes with 02b; a live stream of a deactivated person ends within 25 s, not at once

### faz-20/01-order-and-leftovers — done (7167613)

- Has: `optionRank` (core data/records.ts; lists and groups), report sort by option place (data/report.ts), `sort` on `list` blocks, ui `SortEditor` (app/sort-editor.tsx, also for record blocks), `sortKeys`/`sortText` (model/view-editor.ts), `{n|one|more}` in i18n texts, eval `score` on a copy of the app
- Next step uses: for 02a the platform service (packages/core/src/platform/service.ts: `createUser`, `addMember`), the integrations screen and its role as the pattern, the outbox for mail
- Run: `npx vitest run packages/core/src/data/query.test.ts packages/core/src/data/report.test.ts`
- Decision: D-214 (no index: about 17 ms more at 100k rows)
- Open: CLI and import messages still say "1 row(s)"; the nightly bench has a new case "sort by status"

## Tried and dropped
- (none)
