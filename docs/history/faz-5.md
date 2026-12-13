# Phase 5 — history

Old handoff notes moved out of STATUS.md.

### 01-expression-language — done (b837317)
- Has: packages/spec/src/expr.ts (parseExpr, checkExpr, evaluate, exprRefs, exprTypeOf, toDec/decText/roundDec, plainValue, ExprError) exported from @specdesk/spec and /browser; load.ts checkComputed (EX001–EX006, cycles); schema summary line (2124 bytes, renamed_from moved to common keys)
- Next step uses: `checkExpr(parseExpr(text), scope)` must run before `evaluate(e, {get, rows, now})` (it types refs); `plainValue(v, field.scale)` for storage; deps via `exprRefs` (`table.field` for child refs)
- Run: npx vitest run --project node packages/spec/src/expr.test.ts
- Decision: D-065 (null, empty-table and division semantics)
- Open: computed values are still not stored (02); no dependency-order helper yet (02 builds it from exprRefs)

### 02a-computed-fields-stored — done (3717ede)
- Has: core data/compute.ts (computePlan, computeRows, computeTop, hasComputed, placesOf); records.ts `withComputed` in insert and update (update now builds its SET inside the transaction after reading `before`)
- Next step uses: fetch must fill values before `withComputed` runs (records.ts insert/update); `placesOf(field)` for UI preview rounding (02c)
- Run: npx vitest run --project node packages/core/src/data/compute.test.ts
- Decision: D-066 (stored, rounded per field: money 2 places)
- Open: rows of other objects are not recomputed when an expression changes (02c backfill); goldens now show totals
