# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-records-that-follow-a-change
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-30-faz-38-ara.md](reports/2026-12-30-faz-38-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37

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
| 38 | Sure by itself | active |

## Phase 38 — Sure by itself

| Step | Status | Commit |
| --- | --- | --- |
| [01-only-the-tests-a-change-touches](steps/faz-38/01-only-the-tests-a-change-touches.md) | done | 1a7bbce |
| [02-a-hook-asks-the-platform](steps/faz-38/02-a-hook-asks-the-platform.md) | done | d156f2b |
| [03-a-hook-knows-its-fields](steps/faz-38/03-a-hook-knows-its-fields.md) | done | 5a3f23e |
| [04-any-two-specs](steps/faz-38/04-any-two-specs.md) | done | 051785c |
| [05a-notices-in-the-language-of-the-reader](steps/faz-38/05a-notices-in-the-language-of-the-reader.md) | done | d854279 |
| [05b-no-name-from-the-files](steps/faz-38/05b-no-name-from-the-files.md) | done | 06fe486 |
| [06-records-that-follow-a-change](steps/faz-38/06-records-that-follow-a-change.md) | pending | |
| [07-phase-38-close](steps/faz-38/07-phase-38-close.md) | pending | |

## Latest handoff notes

### faz-38/05b — done (06fe486)

- What there is: core/data/old-names.ts (`keepNames`, `oldNames`; table `sd_core.old_names`, platform schema 41), ui/model/old-names.ts (`stepName`, `withOld`); `names` in the timeline and history of the API; spec/emails.ts (`emailIn`, `emailSpeaks`, `emailTexts`), cli/emails.ts (`emailWords`, the reader's language), `lang` of a new person (API, People screen, `admin --lang`).
- One mistake, one error: `salvage` in spec/issues.ts takes away the smallest wrong part; `SourceFile.leftOut` keeps quiet about what is missing there; `stepNames` counts unreadable transitions too.
- For the next step: `keepNames(db, model)` runs with each migration, a start of the server and a restore; a state that goes keeps its label in `old_names`.
- Run: `npx vitest run packages/cli/src/old-names.test.ts`
- Decision: D-371.
- Open: labels that went before schema 41 are not known (the name is made readable); an organisation taken out does not carry old labels; a plain email text in an app with two languages now gives the warning IN001.

### faz-38/05a — done (d854279)

- What there is: core/notify/title.ts (`titleWords`, `plainTitle`, `saidTitle`), `ruleTitle` and `readableWords` in core/data/notices.ts, column `notifications.words` (platform schema 40), `sayTitle` in ui/model/notice-title.ts, `noticeTitle` in ui/model/inbox.ts for the bell and the emails; `title` of `notify`, `reminders` and `ctx.notify` by language; studio keeps the other languages (`withNoticeText`).
- For the next step: `emails` of an object still take one text (packages/spec/src/emails.ts, cli/src/emails.ts `emailLang`); i18n.ts skips `emails` until then.
- Run: `npx vitest run packages/cli/src/notice-titles.test.ts`
- Decision: D-370. The step was split: 05b has the history, `--lang`, `emails` and one error for one mistake.
- Open: notices from before this version keep their one text; a title of a platform notice (`Acme needs your approval`) names records as before.

### faz-38/04 — done (051785c)

- What: `anySpec`, `specFiles`, `modelOf` (packages/core/src/migrate/any-specs.ts) make valid random specs; `any-specs.test.ts` holds three properties of the migration on PGlite; a failure prints one line to run it again and the smallest YAML pair.
- 25 pairs with a fixed seed take about 6 s in `pnpm test`, the planted mistake 6 s more; nightly job `any-specs` runs 1000 with a new seed that it logs.
- Found and mended: a type change without a cast (`readable` in diff.ts) drops and adds the column; the primary key follows a renamed table (`renameOldKeys` mends older databases); an index name that is taken gets a hash (`distinctIndexes`).
- Run: `SPECDESK_ANY_CASES=200 SPECDESK_ANY_SEED=5 npx vitest run packages/core/src/migrate/any-specs.test.ts`
- Decision: D-369.
- Open: tables are empty in these tests; attachment to multiselect (both `jsonb`) and one file to several change no column type, so old values stay as they were.

## Tried and dropped
- (none)
