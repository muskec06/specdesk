# Phase 46 — Nothing taken for what it is not (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-what-was-replaced](../steps/faz-46/01-what-was-replaced.md) | done | 6aaab68 |
| [02-rules-from-afar](../steps/faz-46/02-rules-from-afar.md) | done | 1699bf9 |
| [03-nothing-left-out-in-silence](../steps/faz-46/03-nothing-left-out-in-silence.md) | done | 453e148 |
| [04-words-at-the-limit](../steps/faz-46/04-words-at-the-limit.md) | done | bf87686 |
| [05-release-0-3](../steps/faz-46/05-release-0-3.md) | done | 1e9e060 |
| [06-phase-46-close](../steps/faz-46/06-phase-46-close.md) | done | 23b1534 |

### 01-what-was-replaced — done (6aaab68)
- What exists: `currentParts` (spec/src/filter.ts) in `listQuery` and related lists, `REPLACED_COLUMN` (core/src/data/export.ts), `_current=true` at the corrected object as well.
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/corrected-parts.test.ts`
- Open: `data export` of parts holds those of replaced records unless `_current=true` is said; the docs say so.

### 04-words-at-the-limit — done (bf87686)
- What exists: `refuseOwnLimit` (core/src/data/record-save.ts) with `limitWords` (rollups.ts): DV028 before the database refuses; `DAY` (ui/src/model/format.ts).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/checks.test.ts`
- Open: a deleted or restored record still gets DA013 when a count breaks a limit, now without the name of the rule.

### 03-nothing-left-out-in-silence — done (453e148)
- What exists: `ImportResult.differs` (core/src/data/import.ts, shown by `formatImport` and the import dialog), `--leave` (cli/src/data.ts), `behindSpec` (cli/src/acting-user.ts), `unopened` in `csvText` (export.ts).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/import-differs.test.ts packages/cli/src/data-behind.test.ts`
- Open: links to users go out as ids in every export.
