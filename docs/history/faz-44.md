# Phase 44 — Work taken over halfway (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-said-to-whoever-types](../steps/faz-44/01-said-to-whoever-types.md) | done | 90607b8 |
| [02-work-under-way](../steps/faz-44/02-work-under-way.md) | done | fff4b2e |
| [03-columns-for-some](../steps/faz-44/03-columns-for-some.md) | done | d4e8b43 |
| [04-seen-before-it-goes](../steps/faz-44/04-seen-before-it-goes.md) | done | d364639 |
| 05-release-0-3, moved to [45/06](../steps/faz-45/06-release-0-3.md) | waits for the user | |
| [06-phase-44-close](../steps/faz-44/06-phase-44-close.md) | done | 3d23c03 |

### 01-said-to-whoever-types — done (90607b8)
- What exists: `stepOf` (core/src/data/data-record.ts: a step by its label, DA007 with the steps), `forTerminal` and `rolesOf` (cli/src/notice-words.ts), `countLost` (core/src/migrate/empty.ts), `skippedHint` (cli/src/data.ts).
- For the next step: words for one without a page go through `forTerminal`.
- Run: `npx vitest run --project node packages/cli/src/by-hand.test.ts`

### 02-work-under-way — done (fff4b2e)
- What exists: `ImportOptions.underWay` (core/src/data/import.ts), `needsOf` and `broughtAlong` (validate.ts), `data import --under-way`, `?under_way=true`, a box in the import window; for admins and new records only. Taking such an import back works in a locked state too.
- Run: `npx vitest run --project node packages/core/src/data/import-under-way.test.ts`

### 03-columns-for-some — done (d4e8b43)
- What exists: `hiddenColumns`, `deniedIn` (spec/src/field-access.ts), `columnRules` (field-rules.ts, SD048), `wholeRows`, `leaveKept`, `withLeftOut` (core/src/data/record-base.ts).
- For the next step: whoever writes rows sends their ids; `data_query` of the MCP server prints them where a column has roles.
- Run: `npx vitest run --project node packages/core/src/data/columns-for-some.test.ts`
- Decision: D-402. The review found nine faults (one high: an approved proposal emptied hidden columns); all are mended in d364639.

### 04-seen-before-it-goes — done (d364639)
- What exists: `sendNow` and `dayOf` (core/src/notify/report-mails.ts), `POST /_report_mails/<id>/_send`, "Send now" in the window, `data saved --show <id>`; `knownKeys` and `withoutGone` (core/src/data/audit.ts).
- For the next step: a report email is built for its next day, so `$month-1` means what it will mean then.
- Run: `npx vitest run --project node packages/cli/src/report-mails.test.ts`
- Decision: history of fields that have gone is for administrators (D-402); erasing a person removes all of it from their records.

### 06-phase-44-close — done (3d23c03)
- What exists: evals and the acceptance run in packages/evals/results/README.md, the plan in docs/steps/faz-45, D-402 in the archive.
- Two reviews of the phase: 9 and 7 findings (four high), five of the second brought in by the mending of the first; all are mended with tests.
- For the next step: `sampleData` and `filled` know rules about states and counts; bulk samples are written in the state they name.
