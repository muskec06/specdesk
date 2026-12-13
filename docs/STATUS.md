# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-5/02b-fetch-and-link-filters
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 4 phase end](reports/2026-12-13-faz-4-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | active |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 5 — Business logic

| Step | Status | Commit |
| --- | --- | --- |
| [01-expression-language](steps/faz-5/01-expression-language.md) | done | b837317 |
| [02a-computed-fields-stored](steps/faz-5/02a-computed-fields-stored.md) | done | 3717ede |
| [02b-fetch-and-link-filters](steps/faz-5/02b-fetch-and-link-filters.md) | pending | |
| [02c-computed-in-ui](steps/faz-5/02c-computed-in-ui.md) | pending | |
| [03-hook-api](steps/faz-5/03-hook-api.md) | pending | |
| [04-workflow-spec](steps/faz-5/04-workflow-spec.md) | pending | |
| [05-workflow-runtime](steps/faz-5/05-workflow-runtime.md) | pending | |
| [06-workflow-ui](steps/faz-5/06-workflow-ui.md) | pending | |
| [07-notifications](steps/faz-5/07-notifications.md) | pending | |
| [08-scheduled-jobs](steps/faz-5/08-scheduled-jobs.md) | pending | |
| [09-logic-e2e](steps/faz-5/09-logic-e2e.md) | pending | |
| [10-faz-6-plani](steps/faz-5/10-faz-6-plani.md) | pending | |

## Latest handoff notes

### 02a-computed-fields-stored — done (3717ede)
- Has: core data/compute.ts (computePlan, computeRows, computeTop, hasComputed, placesOf); records.ts `withComputed` in insert and update (update now builds its SET inside the transaction after reading `before`)
- Next step uses: fetch must fill values before `withComputed` runs (records.ts insert/update); `placesOf(field)` for UI preview rounding (02c)
- Run: npx vitest run --project node packages/core/src/data/compute.test.ts
- Decision: D-066 (stored, rounded per field: money 2 places)
- Open: rows of other objects are not recomputed when an expression changes (02c backfill); goldens now show totals

### 01-expression-language — done (b837317)
- Has: packages/spec/src/expr.ts (parseExpr, checkExpr, evaluate, exprRefs, exprTypeOf, toDec/decText/roundDec, plainValue, ExprError) exported from @specdesk/spec and /browser; load.ts checkComputed (EX001–EX006, cycles); schema summary line (2124 bytes, renamed_from moved to common keys)
- Next step uses: `checkExpr(parseExpr(text), scope)` must run before `evaluate(e, {get, rows, now})` (it types refs); `plainValue(v, field.scale)` for storage; deps via `exprRefs` (`table.field` for child refs)
- Run: npx vitest run --project node packages/spec/src/expr.test.ts
- Decision: D-065 (null, empty-table and division semantics)
- Open: computed values are still not stored (02); no dependency-order helper yet (02 builds it from exprRefs)

### 10-faz-5-plani — done (217fcb5)
- Has: docs/steps/faz-5/01..10; D-063 (expression language), D-064 (hook API); phase report docs/reports/2026-12-13-faz-4-faz-sonu.md; Phase 4 table + notes in docs/history/faz-4.md
- Next step uses: computed exprs in examples/purchasing objects (`sum(lines.qty * lines.estimated_price)`, `qty * price`, `subtotal + tax_total`); `computed` is still unchecked text in packages/spec model
- Run: pnpm -s specdesk check examples/purchasing
- Decision: D-063, D-064; Node 22.23 imports `.ts` hooks without flags (checked)
- Open: `schema` summary has 9 bytes left (2191/2200) — shorten before adding expression/workflow lines; DECISIONS.md is 70 lines but has no changed decisions to archive

## Tried and dropped
- (none)
