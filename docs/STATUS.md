# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02a-said-while-changing
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-31-faz-40-faz-sonu.md](reports/2026-12-31-faz-40-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40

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
| 41 | To be relied on | active |

## Phase 41 — To be relied on

| Step | Status | Commit |
| --- | --- | --- |
| [01-a-new-name-keeps-everything](steps/faz-41/01-a-new-name-keeps-everything.md) | done | b99a3da |
| [02a-said-while-changing](steps/faz-41/02a-said-while-changing.md) | pending | |
| [02b-lines-of-a-table-in-the-history](steps/faz-41/02b-lines-of-a-table-in-the-history.md) | pending | |
| [03-lines-that-know-their-record](steps/faz-41/03-lines-that-know-their-record.md) | pending | |
| [04-smaller-parts](steps/faz-41/04-smaller-parts.md) | pending | |
| [05-release-0-3](steps/faz-41/05-release-0-3.md) | waits for the user | |
| [06-phase-41-close](steps/faz-41/06-phase-41-close.md) | pending | |

## Latest handoff notes

### 01-a-new-name-keeps-everything — done (b99a3da)
- What is there: `core/migrate/names.ts` (`renamedIn`, `renamedBefore`, `moveNames`, `NAMED_COLUMNS`), `renameAudit` in `data/audit-chain.ts`, `data/renames.ts` (`renamedObjects`, `storeWithNames`), `migrate/strays.ts` (`findStrays`, `giveNames`), `specdesk db names`; `app.renamed` in `_spec` for old addresses
- For the next step: `renamedIn(old, next)` says what a migration renames; `migrate/names.test.ts` fails for a text column of the platform nobody placed
- Run: `npx vitest run --project node packages/core/src/migrate/names.test.ts`
- Decision: D-387 (names are rewritten, chains made anew; changes D-371)
- Open: a draft kept in a browser under an old name is not moved; a history of 100,000 entries takes about 6 s in the migration

### faz-40/05 — done (7760b0f, f236769)

- What there is: evals of `packages/evals/results` (2026-12-31, less code), an acceptance run with a catering kitchen, a review of the phase (one high, four medium, five low, all mended), the plan of phase 41.
- Mended: `withComputed` says nothing of a worked out value the person may not read; `askOthers` (core/src/data/records.ts) locks the pair of objects where values do not do, leaves out corrected records, asks on reopening and, with `on`, where the step led; `data` of MCP tries writes with `dry_run`; `plainLines` (cli/src/email-text.ts); idle connections stay 125 s (`KEEP_ALIVE_MS`, server/src/host.ts), browser runs broke off for the 5 s of Node.
- For the next step: nothing in core/src/migrate touches `sd_core`; about twenty tables there have a column `object` (platform/schema.ts).
- Run: `npx vitest run packages/core/src/data/others.test.ts packages/cli/src/mcp-data.test.ts`
- Decision: D-386.
- Open: history is lost with a new name of an object or field → 41/01; 41/05 waits for the user's five answers.

### faz-40/04 — done (ec1f389)

- What there is: `sayImport` (ui/src/model/import-words.ts) and `inWords` (cli/src/notice-words.ts) for `data`; `worded` in server/src/app.ts words the lines of `_import` and `_undo`; `role_labels` in `GET /_demo`; `admitValues` (core/src/schema/physical.ts), `movedSql` and `hasSql` (core/src/migrate/move-values.ts) and `countLeft` know multiselects.
- The nightly run of 40/02b found that a renamed object could take the name of a rule that had not gone yet (MG010): `diffColumns` drops the rules that go first.
- For the next step: a bulk action sends one request for each record, so its lines had their `text` already; `data --server` prints the program's lines only.
- Run: `npx vitest run packages/cli/src/words-to-the-end.test.ts packages/core/src/migrate/migrate.test.ts`
- Decision: D-385.
- Open: the studio shows the names of roles where the spec is edited (steps, rights), as they are written there.

## Tried and dropped
- (none)
