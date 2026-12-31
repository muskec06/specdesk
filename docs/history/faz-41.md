# Phase 41 — To be relied on (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-a-new-name-keeps-everything](../steps/faz-41/01-a-new-name-keeps-everything.md) | done | b99a3da |
| [02a-said-while-changing](../steps/faz-41/02a-said-while-changing.md) | done | 5d31c4f |
| [02b-lines-of-a-table-in-the-history](../steps/faz-41/02b-lines-of-a-table-in-the-history.md) | done | 1222a02 |
| [03-lines-that-know-their-record](../steps/faz-41/03-lines-that-know-their-record.md) | done | 99c3403 |
| [04-smaller-parts](../steps/faz-41/04-smaller-parts.md) | done | df48366 |
| 05-release-0-3, moved to [42/05](../steps/faz-42/05-release-0-3.md) | waits for the user | |
| [06-phase-41-close](../steps/faz-41/06-phase-41-close.md) | done | ac9d99a |

## Handoff notes

### 01-a-new-name-keeps-everything — done (b99a3da)
- What is there: `core/migrate/names.ts` (`renamedIn`, `renamedBefore`, `moveNames`, `NAMED_COLUMNS`), `renameAudit` in `data/audit-chain.ts`, `data/renames.ts` (`renamedObjects`, `storeWithNames`), `migrate/strays.ts` (`findStrays`, `giveNames`), `specdesk db names`; `app.renamed` in `_spec` for old addresses
- For the next step: `renamedIn(old, next)` says what a migration renames; `migrate/names.test.ts` fails for a text column of the platform nobody placed
- Run: `npx vitest run --project node packages/core/src/migrate/names.test.ts`
- Decision: D-387 (names are rewritten, chains made anew; changes D-371)
- Open: a draft kept in a browser under an old name is not moved; a history of 100,000 entries takes about 6 s in the migration

### 02a-said-while-changing — done (5d31c4f)
- What is there: `core/migrate/limits.ts` (`countOutside` MG017, `countUnasked`), `stoppedRules` in `migrate/names.ts`, `readMoves`/`moveAll` in `migrate/move-values.ts` (one line of history for all moves of a field), `RecordService.lines`, `lines` of `exportRows`/`exportXlsx` (`data export --lines`, `_lines` in the API)
- For the next step: a table still says `[n, m]` in `sd_core.audit.changes`, written by `diffRecords` and by `moveAll`; readers and rewriters are listed in the step file of 02b
- Run: `npx vitest run --project node packages/cli/src/db-said.test.ts`
- Decision: D-388 (counted before the migration, not read out of an error)
- Split: 02b has the lines of a table in the history; it touches erasing, rights and renames

### 02b-lines-of-a-table-in-the-history — done (1222a02)
- What is there: `data/audit.ts` (`diffLines`, `keptLines`, `lineSides`, type `LineChange`), read by `erase.ts`/`personal.ts` (`inLines`), `renameAudit` (`rows`), `old-names.ts` (`<table>.<field>`), `moveAll`; words in `ui/model/lines.ts` (`lineTexts`) and `rowLines` in `cli/trial.ts`
- For the next step: `changes[table]` is `[n, m, rows?]`; the start bundle is at 239.9 of 240 KB, so 03 has to save before it adds (texts of `i18n.ts` are in it)
- Run: `npx vitest run --project node packages/core/src/data/audit-lines.test.ts`
- Decision: D-389 (shape and limits; changes D-035)
- Measured: comparing 500 rows takes 4 to 6 ms a save, an entry at most about 20 KB

### 03-lines-that-know-their-record — done (99c3403)
- What is there: `<object>.<field>` in formulas of a line: `ExprScope.record`, `recordScope` and `Plan.reads` (spec/compute.ts), `computeRows(def, table, rows, now, record, earlier)`; `withComputed` writes lines that follow a field of the record; SD048/SD052 look through it; `data copy` (cli/data-record.ts)
- For the next step: `withComputed` (records.ts) keeps rows and record of its first pass (`Pass`); most texts of forms and dashboards moved from `i18n.ts` to `i18n-more.ts`, new ones of lazy screens go there
- Run: `npx vitest run --project node packages/core/src/data/worked-record.test.ts`
- Decision: D-390 (a line reads only what is typed or fetched)
- Tried: the order of the acceptance run of phase 40 without its hook, by hand; start bundle 238.7 of 240 KB

### 04-smaller-parts — done (df48366)
- What exists: no source file over about 1,300 lines (only texts and the fake source of the tests are over 1,200). `core/src/data/records.ts` (3,100 → 350) is put together from `record-types`, `record-base` (tables, rights, rows, audit), `record-links`, `record-values` (worked out, rules), `record-hooks`, `record-save`, `record-steps`, `record-lists`; it is still what others import.
- `spec/src/views.ts` → `view-schemas`, `view-fields`, `view-checks`, `view-blocks`; `load.ts` → `load-fields`, `load-app`, `canonical`. Server: `openapi.ts` → `openapi-parts|objects|around|auth|platform`; the routes of `app.ts` → `routes-lists|records|work|print|imports|everyday`, each `(api, parts: AppParts)`.
- UI: `source.ts` (types) apart from `http-source.ts` and `source-people.ts`; `views.ts` → `list-view`, `form-view`; `dashboard-models`, `view-editor-paper`, `app/form-parts.tsx`.
- For the next step: a new part of a write goes to the file of what it does; parts are handed over (`createSaves(base, links, derived, hooked)`), never imported back from `records.ts`.
- Decision: D-391.
- Open: no behaviour changed, no test but its imports.

### 06-phase-41-close — done (ac9d99a)
- What exists: evals (`packages/evals/results`, 2026-12-31, relied on), an acceptance run with a veterinary clinic, a review of the phase (one high, three medium, one low, all mended), the plan of phase 42.
- Mended: `holders` (core/src/files/journal.ts) asks only tables there are; `keepRenames` (migrate/names.ts) notes what the spec calls renamed as done; `following` in erase.ts; `leaks` (spec/src/field-rules.ts) counts who creates; `visibleChanges` keeps to fields of the spec; `moveSaved` (migrate/saved-queries.ts); `objectHint` (cli).
- For the next step: functions of formulas are in spec/src/expr.ts, listed again in the schema text and `concepts.md`; the context of hooks is `HookContext` in core/src/hooks/types.ts and its text form for HK005.
- Run: `npx vitest run --project node packages/core/src/migrate packages/core/src/data/erase-lines.test.ts`
- Decision: D-392.
- Open: a saved list that names a field that has gone ends in an error → 42/02; 42/05 waits for the user's five answers.
