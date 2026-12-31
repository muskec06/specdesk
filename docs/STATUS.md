# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05-phase-40-close
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-31-faz-40-ara.md](reports/2026-12-31-faz-40-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39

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
| 40 | Less code for the usual | active |

## Phase 40 — Less code for the usual

| Step | Status | Commit |
| --- | --- | --- |
| [01a-rules-that-know-the-week](steps/faz-40/01a-rules-that-know-the-week.md) | done | 02f57d8 |
| [01b-not-while-another-is-open](steps/faz-40/01b-not-while-another-is-open.md) | done | a77a072 |
| [02a-worked-out-unless-typed](steps/faz-40/02a-worked-out-unless-typed.md) | done | cf433a1 |
| [02b-worked-out-in-rows](steps/faz-40/02b-worked-out-in-rows.md) | done | d92f375 |
| [03-what-only-a-screen-does](steps/faz-40/03-what-only-a-screen-does.md) | done | 4523c0a |
| [04-words-to-the-end](steps/faz-40/04-words-to-the-end.md) | done | 5777790 |
| [05-phase-40-close](steps/faz-40/05-phase-40-close.md) | pending | |

## Latest handoff notes

### faz-40/04 — done (ec1f389)

- What there is: `sayImport` (ui/src/model/import-words.ts) and `inWords` (cli/src/notice-words.ts) for `data`; `worded` in server/src/app.ts words the lines of `_import` and `_undo`; `role_labels` in `GET /_demo`; `admitValues` (core/src/schema/physical.ts), `movedSql` and `hasSql` (core/src/migrate/move-values.ts) and `countLeft` know multiselects.
- The nightly run of 40/02b found that a renamed object could take the name of a rule that had not gone yet (MG010): `diffColumns` drops the rules that go first.
- For the next step: a bulk action sends one request for each record, so its lines had their `text` already; `data --server` prints the program's lines only.
- Run: `npx vitest run packages/cli/src/words-to-the-end.test.ts packages/core/src/migrate/migrate.test.ts`
- Decision: D-385.
- Open: the studio shows the names of roles where the spec is edited (steps, rights), as they are written there.

### faz-40/03 — done (4523c0a)

- What there is: packages/cli/src/admin-settings.ts: `specdesk admin emails`, `keeping`, `organisation`, `sign-in` (`settingsArgs`, `settingsCommand`), `noticesOf` for `admin init`, which takes `--roles`; `emailsAt` in trial.ts counts what one email would send at the next look, and keeps nothing.
- For the next step: nothing here touches the screens; the start package is at 239.4 of 240 KB, so 40/04 takes something out first.
- Run: `npx vitest run packages/cli/src/admin-settings.test.ts`
- Decision: D-384.
- Open: deactivating a person and the search for personal data stay on the screen; `emails on` needs `SMTP_URL` in the shell of the command.

### faz-40/02b — done (d92f375)

- What there is: `default: "= …"` on fields of a table: `computeRows(def, table, rows, now, { rows, made, stored })`, `rowWorkedOut`, `bareRows` and `bareDoc` (copies, corrections) in spec/src/compute.ts; `withComputed` in core/src/data/records.ts remembers the rows of its first pass for hooks; `rows[].worked` of `FormField`, `raw` and `bare` of `TableEditor`.
- For the next step: 40/03 is about commands and needs nothing of this; the start package is at 239.4 of 240 KB, so 40/04 has to take something out before it puts words in.
- Run: `npx vitest run packages/core/src/data/worked.test.ts packages/ui/src/app/form-worked.test.tsx`
- Decision: D-383.
- Open: a worked out cell of a line has no mark of its own, only a typed one tells what it would be.

## Tried and dropped
- (none)
