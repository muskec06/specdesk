# Phase 42 — What the clinic missed (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-times-and-days-in-rules](../steps/faz-42/01-times-and-days-in-rules.md) | done | 66596f3 |
| [02-saved-lists-that-fit](../steps/faz-42/02-saved-lists-that-fit.md) | done | 19cf5e4 |
| [03-by-hand-in-a-terminal](../steps/faz-42/03-by-hand-in-a-terminal.md) | done | ff69e95 |
| [04a-what-a-copy-leaves-out](../steps/faz-42/04a-what-a-copy-leaves-out.md) | done | db2b7c7 |
| [04b-a-week-with-hours](../steps/faz-42/04b-a-week-with-hours.md) | done | 49f4bb8 |
| [04c-a-column-for-each-person](../steps/faz-42/04c-a-column-for-each-person.md) | done | ed511ec |
| 05-release-0-3, moved to [43/04](../steps/faz-43/04-release-0-3.md) | waits for the user | |
| [06-phase-42-close](../steps/faz-42/06-phase-42-close.md) | done | 981c9a5 |

### 01-times-and-days-in-rules — done (66596f3)
- What exists: `ceil`, `floor`, `add_minutes`, `add_months` in spec/src/expr.ts (`checkCall`, `call`), `shiftMonths` and `daysBetween` in zone.ts; `DayTools` (core/src/hooks/days.ts) in `HookContext` and `JobContext`.
- For the next step: a new function goes into `FUNCTIONS`, `checkCall`, `call`, the schema text (summary.ts, its budget is in cli/src/index.test.ts) and the hint of EX006.
- Run: `npx vitest run --project node packages/core/src/data/times-in-rules.test.ts`
- Decision: D-393. Tried: `tool-loans` with Haiku, 17/17 checks (13/17 before).

### 02-saved-lists-that-fit — done (19cf5e4)
- What exists: `fitQuery` (core/src/data/fit-query.ts) gives `{ query, gone }`; saved lists have `fits` and `gone`, report emails a line at the top, calendar addresses a word in their name; `strandedSaved` (migrate/names.ts) for `db plan`, `db apply` and the studio.
- Mended on the way (30a87d2): `import { type A }` still loads the file, and two lazy parts of the studio waited for each other for ever in the tests; ESLint refuses it now (`no-import-type-side-effects`).
- For the next step: `effectiveQuery` (ui/model/list-view.ts) is the query a list really asks.
- Run: `npx vitest run --project node packages/core/src/data/fit-query.test.ts packages/core/src/migrate/saved-queries.test.ts`
- Decision: D-394 (what people saved keeps its text).

### 03-by-hand-in-a-terminal — done (ff69e95)
- What exists: `data amend`; `asMeant` (cli/src/option-labels.ts) reads options by label and times on the clock of the app; links to users by name (`resolveKeys`, core/src/data/record-links.ts); numbers of a dry run by type (`short`, cli/src/trial.ts).
- An import for a person with a language has one line for each mistake; without a language the lines for programs as before.
- Run: `npx vitest run --project node packages/cli/src/by-hand.test.ts`
- Decision: D-395.

### 04a-what-a-copy-leaves-out — done (db2b7c7)
- What exists: `copy: false` in the spec, the studio and `copyValues` (spec/src/copy.ts); the names left out come back in `left` and are said.
- The step was split: the week with hours and the names of lines in the history are 04b, with the places to look at in its file.
- Run: `npx vitest run --project node packages/spec/src/copy.test.ts`
- Decision: D-396.

### 04b-a-week-with-hours — done (49f4bb8)
- What exists: `clock`, `hourDay` (parts by day, lanes), `hourSpan`, `eventTime` in ui/src/model/calendar.ts; `hours()` in app/calendar.tsx; `hours 8-18` and `side by side 1/2` in the text form. A month, and a week of dates without times, are as before.
- For the next step: `hourDay(events, date)` lays out any list, so a column for a person is one more call; moving is still by days.
- Run: `npx vitest run --project ui packages/ui/src/app/calendar`
- Decision: none; an entry without an end takes half an hour.

### 04c-a-column-for-each-person — done (ed511ec)
- What exists: `group_by` of a calendar and its mode `day` (`columns`, `groupBy`, `newHref(date, group)` in ui/src/model/calendar.ts); the studio has "Columns of a day"; `render --text "/<object>/views/<view>?_mode=day&_at=<day>"` says who is free.
- `rowName` (core/src/data/audit.ts): a changed row keeps its first link or text on both sides; `lineTexts` (ui/src/model/lines.ts) says what did not change as the name.
- For the next step: 05 waits for the user, so 06 (evals, acceptance run, review, plan of phase 43) is next.
- Run: `npx vitest run --project ui packages/ui/src/app/calendar packages/ui/src/model/lines.test.ts`
- Decision: D-397, D-398.

### 06-phase-42-close — done (981c9a5)
- What exists: evals (`packages/evals/results`, 2026-12-31, hours and people), an acceptance run with a letting agency, a review of the phase (one high, five medium, four low, all mended), the plan of phase 43.
- Mended: `fitQuery(..., report)` knows rows of tables (report emails had lost such filters), groups of a field that went; `isDay` (spec/src/zone.ts) refuses 30 February in hooks, `data` and imports; a row keeps only a short name (`NAME_MAX`, core/src/data/audit.ts); names of users compared by the database, never those of integrations; calendar addresses name people; what `serve` says of emails and jobs.
- For the next step: `JobContext` (core/src/hooks/types.ts, jobs/runner.ts) has no way to run a transition; people do it through `records.transition` (core/src/data/record-steps.ts); the app of the acceptance run took its workflow out for it.
- Run: `npx vitest run --project node packages/core/src/data/fit-query.test.ts packages/core/src/hooks/days.test.ts`
- Decision: none new; D-393 to D-398 are in the archive and the digest.
- Open: 43/04 waits for the user's five answers.
