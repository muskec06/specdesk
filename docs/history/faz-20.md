# Phase 20 — People and daily use (history)

## Handoff notes

### faz-20/01-order-and-leftovers — done (7167613)

- Has: `optionRank` (core data/records.ts; lists and groups), report sort by option place (data/report.ts), `sort` on `list` blocks, ui `SortEditor` (app/sort-editor.tsx, also for record blocks), `sortKeys`/`sortText` (model/view-editor.ts), `{n|one|more}` in i18n texts, eval `score` on a copy of the app
- Next step uses: for 02a the platform service (packages/core/src/platform/service.ts: `createUser`, `addMember`), the integrations screen and its role as the pattern, the outbox for mail
- Run: `npx vitest run packages/core/src/data/query.test.ts packages/core/src/data/report.test.ts`
- Decision: D-214 (no index: about 17 ms more at 100k rows)
- Open: CLI and import messages still say "1 row(s)"; the nightly bench has a new case "sort by status"

### faz-20/02a-people-api — done (0451018)

- Has: core `createPeople` (platform/people.ts: `list`, `add`, `update`, `link`, `forgot`, `openLink`, `setPassword`, `history`), server people.ts (`/_admin/people*`, `/_auth/forgot|link|password`), `memberships.active` and `password_links` (platform schema 12), streams follow their token at each heartbeat, docs/site/people.md
- Next step uses: `GET /_admin/people` → `{data, roles}`; `add` → `{person, link?: {sent, path?, expires_at}}`; `_brand.forgot`; `_auth/members?all=true`; the integrations screen as the pattern (render.ts:314 for its text form)
- Run: `npx vitest run packages/server/src/people.test.ts` (also on PostgreSQL with `SPECDESK_TEST_DATABASE_URL`)
- Decision: D-215; step 02 split into 02a and 02b
- Open: the page `/set-password` that links point to comes with 02b; a live stream of a deactivated person ends within 25 s, not at once

### faz-20/02b-people-screen — done (0907bbe)

- Has: ui app/people.tsx (`PeoplePage`), app/set-password.tsx, app/auth-page.tsx (`AuthPage`, `useBrand`: the card before sign-in), model/people.ts (`peopleView`, `personHistory`, `peopleError`), `renderPeople`; login has "Forgot password?"; `lazyPage` also works before sign-in and passes props
- Next step uses: `AppSource.people`, `members(true)` (with deactivated), `AppState.reload()` (user, roles, spec again); `fakeSource({ people })`
- Run: `node scripts/ui-studio.mjs` (adds its people in the app; screenshots in studio-out/)
- Decision: none lasting; choosing a password signs out whoever was signed in in that browser, then asks for a sign-in
- Open: the UI bundle total is 337.2 of 340 KB, so the next screens need room (or a new budget); the people screen is off in the demo, its phone layout is checked in ui-studio.mjs
