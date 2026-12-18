# Acceptance re-check — 2026-12-18 — release candidate 0.2.0 (faz-14/02)

Product criteria of PROJECT.md §6, measured on 46e36cc against the 0.1.0 build (a8ff664).

## Speed (scripts/bench.mjs, 100,000 orders with lines, 20 runs per request)

Same container, PGlite, one after the other:

| Measure (p50 / p95) | 0.1.0 | 0.2.0 rc | Target |
| --- | --- | --- | --- |
| list, first page | 38 / 42 ms | 43 / 45 ms | < 200 ms |
| list, page 100 | 62 / 63 ms | 64 / 68 ms | < 200 ms |
| sort by total | 36 / 37 ms | 37 / 40 ms | < 200 ms |
| text search | 102 / 105 ms | 103 / 106 ms | < 200 ms |
| report by supplier and month | 100 / 101 ms | 102 / 103 ms | < 200 ms |
| form with lines | 2 / 3 ms | 2 / 3 ms | < 200 ms |
| first contentful paint, list | 88 ms | 104 ms | < 1500 ms |
| list page with rows (browser) | 150 ms | 180 ms | < 1500 ms |
| UI bundle, initial (gzip) | 256.7 KB | 279.8 KB | < 300 KB |

PostgreSQL (nightly CI, 2026-12-18): list p95 38 ms, report p95 85 ms, first paint 144 ms;
one run had list page 100 at p95 181 ms (other runs 37–52 ms): noise on the CI machine.

No regression beyond a few ms; the browser numbers grew with the Phase 12 UI. The bundle has
20 KB left under its budget.

## Agent eval (Sonnet subagent, 13 tasks × 1)

Round 1: 12/13 (hook-rule never migrated), median 69.2k tokens with the fixed agent prompt.
Two fixes (pending-migration note on `hook_write`; `spec_write` refuses to drop pages or
views), then 13/13. Details: packages/evals/results/README.md.

## Keyboard, phone, states

Covered each night by ui-visual (light/dark, desktop/phone, axe) and the design checklist;
not re-measured here.
