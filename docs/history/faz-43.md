# Phase 43 — Moving in and moving on (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-code-that-moves-a-workflow](../steps/faz-43/01-code-that-moves-a-workflow.md) | done | 8d2010f |
| [02-said-where-it-is-asked](../steps/faz-43/02-said-where-it-is-asked.md) | done | 6ea20a0 |
| [03a-after-moving-in](../steps/faz-43/03a-after-moving-in.md) | done | 8076a1f |
| [03b-saved-from-the-command-line](../steps/faz-43/03b-saved-from-the-command-line.md) | done | 28350cb |
| 04-release-0-3, moved to [44/05](../steps/faz-44/05-release-0-3.md) | waits for the user | |
| [05-phase-43-close](../steps/faz-43/05-phase-43-close.md) | done | 655fb42 |

### 01-code-that-moves-a-workflow — done (8d2010f)
- What exists: `ctx.records.transition(object, id, name, values?)` in hooks and jobs (core/src/hooks/records.ts; `system` of `RecordService.transition` in record-steps.ts), names of steps in `hooks/_types.d.ts` (`HookRecord<Steps>`), HK005 for a wrong one, `HOOKS_DEEP` = 50 (record-hooks.ts), DV014 with the call for code.
- For the next step: the acceptance run in packages/evals/results/README.md (2026-12-31) lists what needed a second try; words of codes are in core/src/data/validate.ts and spec/src/codes.ts, `say()` in cli/src/hook-names.ts.
- Run: `npx vitest run --project node packages/core/src/hooks/steps.test.ts`
- Decision: D-399 (states and conditions hold for code; roles, approvals and `not_by` are not asked).
- Open: apps with an older `hooks/_types.d.ts` run `specdesk types` once (HK004 says so).

### 02-said-where-it-is-asked — done (6ea20a0)
- What exists: `byName` in core/src/data/query.ts (QL004 of a link: `landlord.name=...`), `partsHint` (SD055, spec/src/load-fields.ts), `CUT_FORMULA` (spec/src/expr.ts), DV028 with what there is now (`BrokenLimit`, core/src/data/rollups.ts), `linkNames` (cli/src/trial.ts), hints in `render`.
- For the next step: `nameOf` and `readDay` are exported from core; `trial()` tells what a run would do; the start of the screens has 0.3 KB left, so new texts go to i18n-more.ts.
- Run: `npx vitest run --project node packages/core/src/data/query.test.ts packages/spec/src/rollup.test.ts`
- Decision: a link filter keeps asking for the id: a name nobody has would be an empty list instead of an error. The first column of an export stays the id where there is no number, so an import finds the record.
- Open: nothing.

### 03a-after-moving-in — done (8076a1f)
- What exists: reminders and emails of records whose day had passed when they came (imports, late entry), `admin outbox` with automatic emails that wait to be written, the language of an email from a field of the record.
- For the next step: what waits is asked in core/src/notify; `admin outbox --show <id>` prints one email as it reads.
- Run: `npx vitest run --project node packages/core/src/notify`
- Decision: D-400, D-401 and the archive (the start of the screens may take 250 KB).

### 03b-saved-from-the-command-line — done (28350cb)
- What exists: `specdesk data saved <dir> ["/<object>?<filter>"] --user <email>` (cli/src/data-saved.ts): saved lists, report emails, calendar addresses; each checked with the rights of that person.
- For the next step: `ofView` there makes report emails; the window of the screens is ui/src/app/report-mail.tsx.
- Run: `npx vitest run --project node packages/cli/src/data-saved.test.ts`

### 05-phase-43-close — done (655fb42)
- What exists: evals (`packages/evals/results`, 2027-01-01), an acceptance run with a building contractor, a review of the phase (one high, four medium, three low, all mended), the plan of phase 44.
- Mended: `1.250` typed in `data` was read as 1.25, an email preview came in the wrong language, `db plan` did not count what is lost; a test that knew only 2026.
- For the next step: what the contractor missed is phase 44; `check` refuses roles on a column of a table until 44/03.
- Run: `npx vitest run --project node packages/cli/src/data-saved.test.ts packages/core/src/data/import*.test.ts`
- Decision: D-399 to D-401 are in the archive and the digest.
- Open: 44/05 waits for the user's five answers.
