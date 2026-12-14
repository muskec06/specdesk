# Phase 9 / 07 — Performance check

**Goal:** Meet the product targets in PROJECT.md §6 on realistic data.

**Tasks**
- Seed script: 100k purchase orders with lines (`specdesk data seed`); benchmark list, filter, sort, report and form load on PostgreSQL in CI (nightly).
- Targets: list page < 200 ms server time; first paint < 1.5 s (built UI, Playwright metrics); record what misses and fix indexes or queries.
- Bundle size budget for the UI with a check in CI.

**Done when:** nightly benchmark reports numbers and meets the targets or lists the gaps; push.

**Out of scope:** Caching layers, horizontal scaling.
