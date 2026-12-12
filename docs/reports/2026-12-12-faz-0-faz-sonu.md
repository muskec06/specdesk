# specdesk progress report — 2026-12-12 — Phase 0 phase end

## Summary
Phase 0 is complete: toolchain, spec language v0, validator CLI and the reference app spec
are in place with green CI. Since the interim report the Phase 1 (data layer) plan was
written and its main technical choices were decided (D-017..D-021).

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 05-faz-1-plani | 69c570d | Eight Phase 1 step files; query layer, migration, type mapping and tenancy decisions. |
| (01–04, see interim report) | d52d1dd…4dadf77 | Monorepo, spec schema v0, check/explain/schema, examples/purchasing. |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 25 / green | 25 / green | green |
| Agent eval: tokens per task / success rate | – (Phase 6) | – | – |
| check time (examples/purchasing, cold node) | ~0.2 s | ~0.2 s | < 1 s |
| Phase 0 steps done | 5/5 | 4/5 | 5/5 |

## New decisions
- D-017: own thin SQL helpers over a `Db` interface (PGlite in tests, `pg` in production); no ORM.
- D-018: migrations diff a stored schema snapshot; renames only via `renamed_from`; destructive ops opt-in.
- D-019: type mapping (money = numeric(18,4) + one app currency; table = child table; one PG schema per app).
- D-020: tenant filtering in the data layer in Phase 1; row-level security considered in Phase 2.
- D-021: platform user object arrives with auth in Phase 2.

## Risks and open questions
- Own SQL layer means more code to own → keep it small, cover with PGlite tests.
- Single app currency may not fit multi-currency purchasing → revisit after Phase 2.
- License still provisional (D-007) → user decides.

## Next
- faz-1/01 database adapter, 02 spec → physical schema, 03 migrations, 04 CRUD service.
- Needed from the user: license confirmation (D-007) when convenient; nothing blocking.
