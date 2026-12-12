# Phase 1 / 06 — Naming series

**Goal:** Human-readable record names from `naming` patterns.

**Tasks**
- Pattern evaluation: `{YYYY} {YY} {MM} {DD}` (UTC), `{####}` counter, `{field}` values.
- Counter table `sd_series(tenant_id, key, value)`; the key is the pattern with dates filled in; increment with `UPDATE … RETURNING` inside the insert transaction.
- No pattern → `record_name` = title field value if any, else the id.
- Uniqueness of `record_name` per tenant and object (unique index).
- Concurrency test: parallel inserts get distinct numbers.

**Done when:** Tests green; push.

**Out of scope:** Renaming records, custom naming hooks.
