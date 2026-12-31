# Phase 42: handoff notes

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
