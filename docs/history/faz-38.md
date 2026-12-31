# Phase 38 — Sure by itself (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-only-the-tests-a-change-touches](../steps/faz-38/01-only-the-tests-a-change-touches.md) | done | 1a7bbce |
| [02-a-hook-asks-the-platform](../steps/faz-38/02-a-hook-asks-the-platform.md) | done | d156f2b |
| [03-a-hook-knows-its-fields](../steps/faz-38/03-a-hook-knows-its-fields.md) | done | 5a3f23e |
| [04-any-two-specs](../steps/faz-38/04-any-two-specs.md) | done | 051785c |
| [05a-notices-in-the-language-of-the-reader](../steps/faz-38/05a-notices-in-the-language-of-the-reader.md) | done | d854279 |
| [05b-no-name-from-the-files](../steps/faz-38/05b-no-name-from-the-files.md) | done | 06fe486 |
| [06-records-that-follow-a-change](../steps/faz-38/06-records-that-follow-a-change.md) | done | 8ff4b7d |
| [07-phase-38-close](../steps/faz-38/07-phase-38-close.md) | done | 4376532 |

## Handoff notes

### faz-38/01 — done (1a7bbce)

- What: `pnpm test:changed` (scripts/test-changed.mjs) builds and runs the tests that files changed since `origin/main` can touch; `--since HEAD` takes only what is not committed, `--list` runs nothing.
- `readGraph`, `selectTests` (scripts/changed-tests.mjs) follow each imported name through the index files to its module, and count paths written in a test as files it reads (apps, fixtures, documents); schema.ts, codes.ts, package and tool settings ask for every test.
- Numbers, of 338 test files: an app file of training 5 (12 s), ui text/render.ts 88 (5.3 min), core migrate/left.ts 176, purchasing 134; all of them in two shards 9.6 min. A whole step of phase 37 would have touched 227 to 337.
- For the next step: use it inside the step, `pnpm test` before the push.
- Run: `npx vitest run scripts`
- Decision: D-366.
- Open: a type-only import is no edge (the compiler checks those); an index file whose re-export points elsewhere is not followed to its users. Splitting the eval tasks over files made nothing faster.

### faz-38/02 — done (d156f2b)

- What: `checkHookCode` (packages/spec/src/hook-check.ts) finds what a hook asks the machine (clock, chance, network, files, settings) and gives HK003; it blanks comments, texts and patterns first, code inside `${}` counts.
- `// allow HK003: <reason>` on the line or alone before it lets it pass; `check --json` lists these under `allowed`. `hooks/_jobs.ts` is refused only clock and chance; `_shared.ts` counts as a hook.
- For the next step: `ctx.now`, `ctx.today` are as before; the hook reference and `schema hooks` have the rule in one sentence.
- Run: `npx vitest run packages/spec/src/hook-check.test.ts packages/cli/src/index.test.ts`
- Decision: D-367.
- Open: files that hooks import from outside `hooks/` are not looked at, nor a clock reached by another name (`const D = Date`); it finds mistakes, not malice.

### faz-38/03 — done (5a3f23e)

- What: `hookTypes(model)`, `sameTypes` (packages/spec/src/hook-types.ts); `specdesk types <dir>` writes `hooks/_types.d.ts` (packages/cli/src/types.ts: `refreshTypes`, `checkWritten`); HK004 is a warning when it is behind the spec.
- `HookContext<Objects, 'loan'>`, `HookDoc<Objects, 'loan'>` (before_save: each field may be missing), `Objects['loan']` for the other hooks and `prev`, `JobContext<Objects>`. Without parameters all is as before.
- scaffold, `add`, the MCP write tools and the studio write the file again where an app has it; computed, counted and live fields are `readonly`; rows of `list` have no tables.
- Run: `npx vitest run packages/cli/src/types.test.ts packages/spec/src/hook-types.test.ts`
- Decision: D-368.
- Open: only `tsc` or an editor checks a hook against the types, `specdesk check` does not; `where` values are not typed by field; linked paths in filters are not known.

### faz-38/04 — done (051785c)

- What: `anySpec`, `specFiles`, `modelOf` (packages/core/src/migrate/any-specs.ts) make valid random specs; `any-specs.test.ts` holds three properties of the migration on PGlite; a failure prints one line to run it again and the smallest YAML pair.
- 25 pairs with a fixed seed take about 6 s in `pnpm test`, the planted mistake 6 s more; nightly job `any-specs` runs 1000 with a new seed that it logs.
- Found and mended: a type change without a cast (`readable` in diff.ts) drops and adds the column; the primary key follows a renamed table (`renameOldKeys` mends older databases); an index name that is taken gets a hash (`distinctIndexes`).
- Run: `SPECDESK_ANY_CASES=200 SPECDESK_ANY_SEED=5 npx vitest run packages/core/src/migrate/any-specs.test.ts`
- Decision: D-369.
- Open: tables are empty in these tests; attachment to multiselect (both `jsonb`) and one file to several change no column type, so old values stay as they were.

### faz-38/05a — done (d854279)

- What there is: core/notify/title.ts (`titleWords`, `plainTitle`, `saidTitle`), `ruleTitle` and `readableWords` in core/data/notices.ts, column `notifications.words` (platform schema 40), `sayTitle` in ui/model/notice-title.ts, `noticeTitle` in ui/model/inbox.ts for the bell and the emails; `title` of `notify`, `reminders` and `ctx.notify` by language; studio keeps the other languages (`withNoticeText`).
- For the next step: `emails` of an object still take one text (packages/spec/src/emails.ts, cli/src/emails.ts `emailLang`); i18n.ts skips `emails` until then.
- Run: `npx vitest run packages/cli/src/notice-titles.test.ts`
- Decision: D-370. The step was split: 05b has the history, `--lang`, `emails` and one error for one mistake.
- Open: notices from before this version keep their one text; a title of a platform notice (`Acme needs your approval`) names records as before.

### faz-38/05b — done (06fe486)

- What there is: core/data/old-names.ts (`keepNames`, `oldNames`; table `sd_core.old_names`, platform schema 41), ui/model/old-names.ts (`stepName`, `withOld`); `names` in the timeline and history of the API; spec/emails.ts (`emailIn`, `emailSpeaks`, `emailTexts`), cli/emails.ts (`emailWords`, the reader's language), `lang` of a new person (API, People screen, `admin --lang`).
- One mistake, one error: `salvage` in spec/issues.ts takes away the smallest wrong part; `SourceFile.leftOut` keeps quiet about what is missing there; `stepNames` counts unreadable transitions too.
- For the next step: `keepNames(db, model)` runs with each migration, a start of the server and a restore; a state that goes keeps its label in `old_names`.
- Run: `npx vitest run packages/cli/src/old-names.test.ts`
- Decision: D-371.
- Open: labels that went before schema 41 are not known (the name is made readable); an organisation taken out does not carry old labels; a plain email text in an app with two languages now gives the warning IN001.

### faz-38/06 — done (8ff4b7d)

- What there is: `specdesk db move` (cli/db.ts) over core/migrate/move-values.ts (`moveValues`) and empty.ts (`countEmpty`); `Column.preset` and `PhysicalSchema.moved` in the stored snapshot; `update(..., { keepSame: true })` with data/same.ts, `PATCH ?same=keep`; `render --text` finds by `find` of data-record.ts; live values without records say what does not filter them.
- For the next step: a move before `db apply` widens the rule of the column in the database and in the snapshot; the migration puts the rule of the spec back and works the object out again.
- Run: `npx vitest run packages/cli/src/db-move.test.ts packages/core/src/migrate/left.test.ts`
- Decision: D-372 (`--user` is asked for the history only, no membership is).
- Open: options of a `multiselect` are not moved (an import does it); a database from before this step is told once of every `default` whose field has empty records; MG015 is new.

### faz-38/07 — done (4376532)

- What there is: eval `tool-loans` (app `packages/evals/apps/tools-start`), an acceptance run with bicycle repairs, a review of the phase (three medium, seven low, all mended but the blind spots of HK003, which the docs now name).
- Mended: linked titles in notices are asked for again when read (`openLinks` in core/data/notices.ts), erasing takes notices of other records, `someRows` in records.ts tells only who may open the record, the hook of a transition that writes itself is told so (`OWN_RECORD`), `missingInDatabase` in core/db/faults.ts.
- For the next step: 39/01 needs the types of `@specdesk/core` in the command line; `typescript` is already loaded by cli/src/mcp-write.ts.
- Run: `npx vitest run packages/cli/src/notice-titles.test.ts packages/cli/src/old-names.test.ts packages/cli/src/db-move.test.ts`
- Decision: D-373.
- Open: refusals are English, hooks are not checked against their types; phase 39 has both.
