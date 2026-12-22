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
