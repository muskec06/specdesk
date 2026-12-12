# Phase 1 / 07 — Purchasing end-to-end and performance smoke

**Goal:** Prove the data layer with the reference app.

**Tasks**
- Scenario test: migrate examples/purchasing on PGlite; create suppliers, items, a purchase request with lines, a purchase order from it; update, list, soft delete.
- Seed helper (deterministic fake data) usable later by UI/demo.
- Performance smoke: 10k purchase orders, list page (50 rows, sorted) time is logged; budget recorded in the report (PostgreSQL target < 200 ms stays for Phase 2 server).
- `pnpm specdesk db apply examples/purchasing --pglite .data/dev` documented in README.

**Done when:** Scenario green in CI; push.

**Out of scope:** API, UI.
