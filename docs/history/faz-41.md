# Phase 41: handoff notes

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
