# Phase 20 — People and daily use (history)

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-order-and-leftovers](../steps/faz-20/01-order-and-leftovers.md) | done | 7167613 |
| [02a-people-api](../steps/faz-20/02a-people-api.md) | done | 0451018 |
| [02b-people-screen](../steps/faz-20/02b-people-screen.md) | done | 0907bbe |
| [03-as-a-role](../steps/faz-20/03-as-a-role.md) | done | 8af4037 |
| [04-several-choices](../steps/faz-20/04-several-choices.md) | done | 81c9f3c |
| [05a-fewer-steps](../steps/faz-20/05a-fewer-steps.md) | done | 34c8135 |
| [05b-pickers](../steps/faz-20/05b-pickers.md) | done | e81b4ee |
| [06-phase-20-close](../steps/faz-20/06-phase-20-close.md) | done | 4c3e6a8 |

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

### faz-20/03-as-a-role — done (8af4037)

- Has: `roles` on menu groups and pages (spec views.ts, applied in `modelFor`, links to closed pages go too), warning VW017 (page nobody finds), `preview(path, ops, route, as)`, `createObject(name, fields, access)` (cli scaffold.ts `ObjectAccess`), MCP `data` `as`, ui app/role-picks.tsx (`RolePicks`)
- Next step uses: `useSpecRoles()` (app/studio-draft.tsx: the roles as saved, not only as applied); `RolePicks` as a pattern for ticking several choices
- Run: `npx vitest run packages/spec/src/shown-to.test.ts packages/cli/src/studio.test.ts`; `node scripts/ui-studio.mjs` (128 actions)
- Decision: D-216; UI tests wait up to 4 s for an element (a loaded machine failed at 1 s)
- Open: 337.9 of 340 KB of UI code used, so step 04 must trim or decide a new budget; a page's `roles` hide it, records stay guarded by permissions only

### faz-20/04 — done (81c9f3c)

- Has: field type `multiselect` (jsonb list, `[has]=a,b`, SD049) through spec, migration (text with commas splits), import, export, OpenAPI, forms, lists, boards, filter bar and studio; the helpdesk article tags use it. Fixed on the way: `multiple` attachments could not be written on PostgreSQL (`stored` in data/records.ts).
- Next step uses: `Picks` (ui components/picks.tsx: checkbox group, also behind `RolePicks`), `CellText` with `cell.badges`.
- Run: `npx vitest run packages/core/src/data/multiselect.test.ts` (nightly also on PostgreSQL).
- Decision: D-217.
- Open: the UI is 338.5 of 340 KB gzip in total, so 20/05 has to trim first. Tests leave folders in the temp directory (42 GB after many runs in one container).

### faz-20/05a — done (34c8135)

- Has: `app/new-fields.tsx` (`NewFields`, `useTargets`), `newFieldsOps`, `nameFrom`, `labelFor`, `shortFields` (ui model/object-editor.ts); "Create and add another"; `newWorkflowOps` with a transition per option; pickers that add at once (view, block, menu group, condition); lists without TanStack Table.
- Next step uses: `RolePicks`/`Picks`, `SortEditor`, `FieldLine` in app/object-editor.tsx (settings still typed); sizes 256.9 / 327.3 KB of 300 / 340.
- Run: `node scripts/ui-studio.mjs` (82 actions, fails above 85; pictures in studio-out/)
- Decision: D-218; step 05 split, typed settings are 05b
- Open: labels made while the studio is in Turkish are written as `{ tr: … }`; the text form of objects not applied yet shows names, not labels, in the side list

### faz-20/05b — done (e81b4ee)

- Has: `Choice` (app/choice.tsx), `MeasureEditor` (app/measure-editor.tsx), `measureText` (model/view-editor.ts), `optionListOps`/`renameOptionOps`/`fetchable`/`savedNames` (model/object-editor.ts); `SortEditor system={false}`; `Notify` in access-editor.tsx.
- Next step uses: nothing new; sizes 257.1 / 329.3 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/app`; `node scripts/ui-studio.mjs` (82 actions)
- Decision: D-219 (a saved option keeps its value, its label changes)
- Open: fields of an object not applied yet are not offered to blocks and copied fields; file types, sample values, `set` values, links and page actions are still typed

### faz-20/06 — done (4c3e6a8)

- Has: eval task `choices-order`, `in_order` in render checks, results after phase 20 (evals/results/README.md); `strictArguments` (cli mcp.ts); `spec_patch` starts a views file; bench second try.
- Next step uses: `HIDDEN` and the create path in core data/records.ts, ui app/form.tsx and list-tools.tsx (record menu); sizes 257.1 / 329.3 KB of 300 / 340.
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`; `node scripts/bench.mjs`
- Decision: D-220 (unknown arguments refused), D-221 (Phase 21), D-222 (bench second try)
- Open: the slow first page in two nightly runs is not explained; the last hints are not measured with agents; release decisions and a try on a real phone → user
