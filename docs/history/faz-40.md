# Phase 40 — Less code for the usual (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01a-rules-that-know-the-week](../steps/faz-40/01a-rules-that-know-the-week.md) | done | 02f57d8 |
| [01b-not-while-another-is-open](../steps/faz-40/01b-not-while-another-is-open.md) | done | a77a072 |
| [02a-worked-out-unless-typed](../steps/faz-40/02a-worked-out-unless-typed.md) | done | cf433a1 |
| [02b-worked-out-in-rows](../steps/faz-40/02b-worked-out-in-rows.md) | done | d92f375 |
| [03-what-only-a-screen-does](../steps/faz-40/03-what-only-a-screen-does.md) | done | 4523c0a |
| [04-words-to-the-end](../steps/faz-40/04-words-to-the-end.md) | done | 5777790 |
| [05-phase-40-close](../steps/faz-40/05-phase-40-close.md) | done | 7760b0f |

## Handoff notes

### faz-40/01a — done (02f57d8)

- What there is: `weekday(d)` (1 Monday to 7 Sunday), `month(d)`, `year(d)` in spec/src/expr.ts (`DAY_PARTS`), of a day or of a time on the clock of the app.
- For the next step: a set of a transition reads them (`packages/core/src/data/week.test.ts`).
- Run: `npx vitest run packages/spec/src/expr.test.ts packages/core/src/data/week.test.ts`
- Decision: D-380.
- Open: step 01 was split, 01b has the rule about other records.

### faz-40/01b — done (a77a072)

- What there is: `checks.<name>: { none, where, on?, message, field? }`, in the model `ObjectDef.guards` (`canonicalGuards` in spec/src/checks.ts, `checkFilled` in load.ts, SD056); `askOthers` in core/src/data/records.ts asks it after the write, behind a lock on the values named with `=`; refused with DV029.
- The studio shows such a rule and keeps it, also when a field is renamed (`others` of `RuleRow`, `ruleAsks`); it is written in the file.
- Run: `npx vitest run packages/core/src/data/others.test.ts packages/ui/src/app/checks-editor.test.tsx`
- Decision: D-381.
- Open: a record that begins to meet the filter by a change of its own is not looked for; `tool-loans` keeps its hook, as its brief wants an error code of its own.

### faz-40/02a — done (7e52af4, cf433a1)

- What there is: `default: "= lent_on + 14"` → `Field.worked` (`workedText` in spec/src/expr.ts, `computeTop(def, doc, now, earlier)` and `workedOut` in spec/src/compute.ts, SD062); `withComputed` in core/src/data/records.ts keeps what was typed over hooks and checks what was worked out; `FormField.worked` and its line under the input in form.tsx; `valid_until` of the quotes example.
- For the next step: `Step.open` in `computePlan`; `computeRows` has no rows from before yet; the start package has 0.9 KB left.
- Run: `npx vitest run packages/core/src/data/worked.test.ts packages/ui/src/app/form-worked.test.tsx`
- Decision: D-382.
- Open: rows of tables are refused (02b); a renamed field in a formula is told by `check`, not rewritten, as for `computed`.

### faz-40/02b — done (d92f375)

- What there is: `default: "= …"` on fields of a table: `computeRows(def, table, rows, now, { rows, made, stored })`, `rowWorkedOut`, `bareRows` and `bareDoc` (copies, corrections) in spec/src/compute.ts; `withComputed` in core/src/data/records.ts remembers the rows of its first pass for hooks; `rows[].worked` of `FormField`, `raw` and `bare` of `TableEditor`.
- For the next step: 40/03 is about commands and needs nothing of this; the start package is at 239.4 of 240 KB, so 40/04 has to take something out before it puts words in.
- Run: `npx vitest run packages/core/src/data/worked.test.ts packages/ui/src/app/form-worked.test.tsx`
- Decision: D-383.
- Open: a worked out cell of a line has no mark of its own, only a typed one tells what it would be.

### faz-40/03 — done (4523c0a)

- What there is: packages/cli/src/admin-settings.ts: `specdesk admin emails`, `keeping`, `organisation`, `sign-in` (`settingsArgs`, `settingsCommand`), `noticesOf` for `admin init`, which takes `--roles`; `emailsAt` in trial.ts counts what one email would send at the next look, and keeps nothing.
- For the next step: nothing here touches the screens; the start package is at 239.4 of 240 KB, so 40/04 takes something out first.
- Run: `npx vitest run packages/cli/src/admin-settings.test.ts`
- Decision: D-384.
- Open: deactivating a person and the search for personal data stay on the screen; `emails on` needs `SMTP_URL` in the shell of the command.

### faz-40/04 — done (ec1f389)

- What there is: `sayImport` (ui/src/model/import-words.ts) and `inWords` (cli/src/notice-words.ts) for `data`; `worded` in server/src/app.ts words the lines of `_import` and `_undo`; `role_labels` in `GET /_demo`; `admitValues` (core/src/schema/physical.ts), `movedSql` and `hasSql` (core/src/migrate/move-values.ts) and `countLeft` know multiselects.
- The nightly run of 40/02b found that a renamed object could take the name of a rule that had not gone yet (MG010): `diffColumns` drops the rules that go first.
- For the next step: a bulk action sends one request for each record, so its lines had their `text` already; `data --server` prints the program's lines only.
- Run: `npx vitest run packages/cli/src/words-to-the-end.test.ts packages/core/src/migrate/migrate.test.ts`
- Decision: D-385.
- Open: the studio shows the names of roles where the spec is edited (steps, rights), as they are written there.

### faz-40/05 — done (7760b0f, f236769)

- What there is: evals of `packages/evals/results` (2026-12-31, less code), an acceptance run with a catering kitchen, a review of the phase (one high, four medium, five low, all mended), the plan of phase 41.
- Mended: `withComputed` says nothing of a worked out value the person may not read; `askOthers` (core/src/data/records.ts) locks the pair of objects where values do not do, leaves out corrected records, asks on reopening and, with `on`, where the step led; `data` of MCP tries writes with `dry_run`; `plainLines` (cli/src/email-text.ts); idle connections stay 125 s (`KEEP_ALIVE_MS`, server/src/host.ts), browser runs broke off for the 5 s of Node.
- For the next step: nothing in core/src/migrate touches `sd_core`; about twenty tables there have a column `object` (platform/schema.ts).
- Run: `npx vitest run packages/core/src/data/others.test.ts packages/cli/src/mcp-data.test.ts`
- Decision: D-386.
- Open: history is lost with a new name of an object or field → 41/01; 41/05 waits for the user's five answers.

### faz-40/03 — done (4523c0a)

- What there is: packages/cli/src/admin-settings.ts: `specdesk admin emails`, `keeping`, `organisation`, `sign-in` (`settingsArgs`, `settingsCommand`), `noticesOf` for `admin init`, which takes `--roles`; `emailsAt` in trial.ts counts what one email would send at the next look, and keeps nothing.
- For the next step: nothing here touches the screens; the start package is at 239.4 of 240 KB, so 40/04 takes something out first.
- Run: `npx vitest run packages/cli/src/admin-settings.test.ts`
- Decision: D-384.
- Open: deactivating a person and the search for personal data stay on the screen; `emails on` needs `SMTP_URL` in the shell of the command.

### faz-40/04 — done (ec1f389)

- What there is: `sayImport` (ui/src/model/import-words.ts) and `inWords` (cli/src/notice-words.ts) for `data`; `worded` in server/src/app.ts words the lines of `_import` and `_undo`; `role_labels` in `GET /_demo`; `admitValues` (core/src/schema/physical.ts), `movedSql` and `hasSql` (core/src/migrate/move-values.ts) and `countLeft` know multiselects.
- The nightly run of 40/02b found that a renamed object could take the name of a rule that had not gone yet (MG010): `diffColumns` drops the rules that go first.
- For the next step: a bulk action sends one request for each record, so its lines had their `text` already; `data --server` prints the program's lines only.
- Run: `npx vitest run packages/cli/src/words-to-the-end.test.ts packages/core/src/migrate/migrate.test.ts`
- Decision: D-385.
- Open: the studio shows the names of roles where the spec is edited (steps, rights), as they are written there.

### faz-40/05 — done (7760b0f, f236769)

- What there is: evals of `packages/evals/results` (2026-12-31, less code), an acceptance run with a catering kitchen, a review of the phase (one high, four medium, five low, all mended), the plan of phase 41.
- Mended: `withComputed` says nothing of a worked out value the person may not read; `askOthers` (core/src/data/records.ts) locks the pair of objects where values do not do, leaves out corrected records, asks on reopening and, with `on`, where the step led; `data` of MCP tries writes with `dry_run`; `plainLines` (cli/src/email-text.ts); idle connections stay 125 s (`KEEP_ALIVE_MS`, server/src/host.ts), browser runs broke off for the 5 s of Node.
- For the next step: nothing in core/src/migrate touches `sd_core`; about twenty tables there have a column `object` (platform/schema.ts).
- Run: `npx vitest run packages/core/src/data/others.test.ts packages/cli/src/mcp-data.test.ts`
- Decision: D-386.
- Open: history is lost with a new name of an object or field → 41/01; 41/05 waits for the user's five answers.
