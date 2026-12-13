# Phase 5 / 02b — Fetched values and link filters on save

**Goal:** Values copied from linked records, and link filters enforced on the server.

**Tasks**
- Spec `fetch: <link>.<field>` (on a field of the same object or child row): copies the linked record's value on save when the field is empty; check codes for unknown link/field and type mismatch; summary line.
- core: one query per link target per write; fetched values feed computed fields (order: fetch → compute).
- Enforce link field `filter` on save: DV code with the filter in the hint (closes the Phase 4 open item).
- Purchasing: order line `price` fetches `item.last_price`.

**Done when:** Spec + core + API tests; push.

**Out of scope:** UI (02c).
