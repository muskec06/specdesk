# faz-46: handoff notes

### 01-what-was-replaced — done (6aaab68)
- What exists: `currentParts` (spec/src/filter.ts) in `listQuery` and related lists, `REPLACED_COLUMN` (core/src/data/export.ts), `_current=true` at the corrected object as well.
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/corrected-parts.test.ts`
- Open: `data export` of parts holds those of replaced records unless `_current=true` is said; the docs say so.
