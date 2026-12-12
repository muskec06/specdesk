# specdesk progress report — 2026-12-12 — Phase 1 phase end

## Summary
Phase 1 (data layer) is complete: any spec becomes PostgreSQL tables, migrates safely,
and supports validated CRUD with child rows, tenancy, optimistic locking and naming series.
The purchasing example runs end to end on PGlite in CI; Phase 2 (API and auth) is planned.

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 05-field-validation | f17f2f0 | All-issues-at-once validation, defaults, readonly/system writes, same-tenant links. |
| 06-naming-series | dff365f | Pattern names with per-tenant counters in the insert transaction. |
| 07-purchasing-e2e | 4e55bb9 | Example as package: seed, full flow scenario, 10k-row list smoke. |
| 08-faz-2-plani | 9f66485 | Nine Phase 2 steps; auth, permissions, query, REST decisions. |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 101 / green | 71 / green | green |
| List page, 10k rows (PGlite, in process) | ~15–25 ms | – | < 200 ms (server, Phase 2) |
| Test suite time (local) | ~12 s | ~8 s | < 30 s |
| Agent eval: tokens per task / success rate | – (Phase 6) | – | – |

## New decisions
- D-026: validate everything first; defaults; readonly via system writes; tenant-safe links.
- D-027: naming series and id fallback; title_field is display only.
- D-028: examples are workspace packages with seed and scenario tests.
- D-029..D-033: built-in auth with opaque tokens, `only: own` row rule, `field[op]=value` queries, REST layout, no RLS yet.

## Risks and open questions
- pg adapter and row-lock concurrency not yet run on a real PostgreSQL → optional nightly job in faz-2/08.
- Computed fields stay empty until Phase 5 → totals in the example are blank.
- License still provisional (D-007) → user decides.

## Next
- faz-2/01 platform tables and users, 02 permissions, 03 audit log, 04 query language.
- Needed from the user: license confirmation (D-007) when convenient; nothing blocking.
