# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02b-lines-in-one-go (the tag `v0.3.1` and 03a wait for the user)
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-01-faz-46-faz-sonu.md](reports/2027-01-01-faz-46-faz-sonu.md)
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
| 47 | A pilot | active |

## Phase 47 — A pilot

| Step | Status | Commit |
| --- | --- | --- |
| [01a-a-role-where-it-holds](steps/faz-47/01a-a-role-where-it-holds.md) | done | fa3ed86 |
| [01b-side-by-side](steps/faz-47/01b-side-by-side.md) | done | 8ded81b |
| [02-quick-to-mend](steps/faz-47/02-quick-to-mend.md) | done | ec65cd5 |
| [02b-lines-in-one-go](steps/faz-47/02b-lines-in-one-go.md) | pending | |
| [02c-narrowed-picks](steps/faz-47/02c-narrowed-picks.md) | pending | |
| [03a-the-work](steps/faz-47/03a-the-work.md) | waits for the user | |
| [03b-moved-in](steps/faz-47/03b-moved-in.md) | pending | |
| [04-the-month](steps/faz-47/04-the-month.md) | pending | |
| [05-phase-47-close](steps/faz-47/05-phase-47-close.md) | pending | |

## Latest handoff notes

### 01b-side-by-side — done (8ded81b)
- What exists: the list "What came out" in docs/steps/faz-47/01b-side-by-side.md; `adds` in packages/spec/src/load-fields.ts: the hint of `SD055` no longer suggests sums that give another figure.
- For the next step: 02b starts at the related records of a form; the lines are those with `belongs: true`.
- Run: `npx vitest run packages/spec/src/rollup.test.ts`
- Decision: none; the two gaps met in every document became steps 02b and 02c, the rest wishes.
- Open: the app of the comparison stays outside the repository; its last 3 figures were not tried with a hook.

### 02-quick-to-mend — done (ec65cd5)
- What exists: "A small release" and "The way back" in docs/RELEASE.md, 0.3.1 in CHANGELOG.md and the packages, workflows on actions for Node 24, `latest` and the docs online only for the highest tag.
- For the next step: nothing; the tag `v0.3.1` is the user's.
- Run: `node scripts/release-notes.mjs 0.3.1 https://github.com/muskec06/specdesk --dated`
- Decision: D-410.
- Open: `publish` with the new actions runs for the first time with that tag; when it fails, mend it on main and run the job again or release 0.3.2.

### 01a-a-role-where-it-holds — done (fa3ed86)
- What exists: `rolesOn` (spec/src/permissions.ts), `rolesHere`, `Actor.linked` and `assumeLinked` (transitions.ts), `onRecord` (core/src/data/record-steps.ts), `elsewhere` of a form (ui/src/model/form-view.ts).
- For the next step: who calls `transitionBlockers` or `amendBlocker` on the server gives `linked`; without it a rule over links is not met.
- Run: `npx vitest run --project node packages/core/src/data/roles-here.test.ts`
- Decision: D-409.
- Open: it is in 0.3.0 too, so 0.3.1 (47/02) should go out soon; `read` and `write` of a field do not look at the record.

## Tried and dropped
- (none)
