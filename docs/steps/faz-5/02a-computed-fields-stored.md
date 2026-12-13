# Phase 5 / 02a — Computed fields stored on save

**Goal:** Computed fields are stored and always right after every write.

**Tasks**
- core `data/compute.ts`: per object a plan from 01's checker (child-row fields, then parent fields in dependency order); values rounded to the field scale (int → 0 places).
- Insert computes from the validated values; update merges the patch onto the stored record (inside the transaction) and writes the recomputed fields; child computed fields only for rows being written.
- Computed values are never accepted from the client (DV009 stays); sample data gets computed values.
- Purchasing totals stored: dashboard "Order value" KPI not empty; goldens updated.

**Done when:** Tests for evaluation order, update merge, rounding, empty tables; API test returns totals; push.

**Out of scope:** fetch-from and link filter enforcement (02b); UI live preview and backfill (02c).
