# Phase 18 — history

### faz-18/01-report-measures — done (30e41f7)
- Has: spec measure.ts `share where <f>[ of <f>]` (MeasureParts `of`), expr.ts `hours_between(a, b)`; core aggregate.ts/report.ts/records.ts share in SQL; ui model/report.ts `SHARE_FIELD`, format.ts `percentText`, view-editor.tsx edits measures with conditions as text; helpdesk `in_time`, `resolve_hours` computed, hook `measure_resolution` gone
- Next step uses: core records.ts `beforeSave`/`checkLinks` (DV013), hooks/records.ts `hookRecords`, cli mcp-write.ts `dropObjectRefs`, scripts/bench.mjs
- Run: `npx vitest run packages/spec/src/measure.test.ts packages/core/src/data/report.test.ts packages/ui/src/app/report.test.tsx`
- Decision: D-200; `schema views` budget +40 bytes
- Open: search p95 rose because of slower runners, not code (A/B on one machine: equal), but the nightly bench failed once at 201 ms → 18/02
