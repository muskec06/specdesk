# Phase 18 — history

### faz-18/01-report-measures — done (30e41f7)
- Has: spec measure.ts `share where <f>[ of <f>]` (MeasureParts `of`), expr.ts `hours_between(a, b)`; core aggregate.ts/report.ts/records.ts share in SQL; ui model/report.ts `SHARE_FIELD`, format.ts `percentText`, view-editor.tsx edits measures with conditions as text; helpdesk `in_time`, `resolve_hours` computed, hook `measure_resolution` gone
- Next step uses: core records.ts `beforeSave`/`checkLinks` (DV013), hooks/records.ts `hookRecords`, cli mcp-write.ts `dropObjectRefs`, scripts/bench.mjs
- Run: `npx vitest run packages/spec/src/measure.test.ts packages/core/src/data/report.test.ts packages/ui/src/app/report.test.tsx`
- Decision: D-200; `schema views` budget +40 bytes
- Open: search p95 rose because of slower runners, not code (A/B on one machine: equal), but the nightly bench failed once at 201 ms → 18/02

### faz-18/02a-leftovers — done (98eba34)
- Has: core hooks/calls.ts `createHookCalls` (call, run, close), used by data/records.ts `runHooks` and jobs/runner.ts; records.ts `hookRows`, `mismatches` (DV013 in words); ui model/views.ts leaves out transitions of other roles; cli mcp-write.ts `sampleFor`
- Next step uses: core data/query.ts and conditions.ts (`search` condition), schema/physical.ts indexes, migrate/, scripts/bench.mjs
- Run: `npx vitest run packages/core/src/hooks packages/core/src/jobs packages/cli/src/mcp-write.test.ts`
- Decision: D-201; step 02 split: search speed is 02b
- Open: rows a hook left alone are not validated again (on purpose); the API still lists transitions of other roles with their blockers

### faz-18/02b-search-speed — done (adf344f)
- Has: core migrate/search-index.ts (`planSearchIndexes`, `createSearchIndexes`, `dropSearchIndexes`, `searchIndexText`), called by `applyMigration` when it gets the model; `createPgliteDb(dir, { pg_trgm })` for tests; `db plan`, `db apply` and `serve --migrate` name the indexes
- Nightly bench p95: common word 21 ms, one record 8, across the app 27, every record 85 (before, slow runner: 148, 201, 189, 155)
- Next step uses: nothing from here; phone layout starts in packages/ui/src/app (shell, list, form)
- Run: `npx vitest run packages/core/src/migrate/search-index.test.ts`
- Decision: D-202
- Open: one or two letters and searches matching nearly everything still read the table; auth.test.ts no longer fails at the turn of a minute

### faz-18/02c-visual-polish — done (770132f)
- Has: spec icons.ts (`ICON_NAMES`), tone.ts (`optionTones`), keys `icon`, `tone`, `sample`, `logo_dark`; ui components/icon.tsx, logo.tsx, app/lazy-page.tsx (studio, proposals, integrations), model/views.ts `currentHref`, workflow.ts `tonesOf`, charts.tsx `partColors`; core sample.ts `history`, `userOf`
- Next step uses: app/form.tsx (side column under `@4xl`, header buttons), table-editor.tsx (scrolls sideways on a phone), list.tsx, shell.tsx header and demo banner
- Run: `node scripts/ui-visual.mjs` (after build and build:app), `npx vitest run packages/spec/src/tone.test.ts packages/ui/src`
- Decision: D-203; a wrong key inside a map form is now named (issues.ts `invalid_union`); `schema` budget 2900
- Open: the compare block says "sum Total" without a label; long item names are still cut in child tables at 1280 px; the studio has no picker for `icon` and `tone`
