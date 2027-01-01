# faz-46: handoff notes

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
