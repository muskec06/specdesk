# Phase 5 / 02 — Computed and fetched fields

**Goal:** Computed fields are stored and always right; forms show them live.

**Tasks**
- core: on insert/update compute child-row fields, then parent fields in dependency order (from 01's checker); stored in their columns, never accepted from the client (DV code if sent).
- `fetch: <link>.<field>` copies a value from the linked record on save (e.g. line `price` from `item.last_price` when empty); spec + check codes.
- Enforce link field `filter` on save (DV code with the filter in the hint); closes the Phase 4 open item.
- UI form: live preview of computed fields with the same evaluator; fetched values fill on pick.
- `specdesk db` backfill: `db apply` recomputes stored computed columns when an expression changes (reported in the plan).

**Done when:** Purchasing totals stored and shown (KPI "Order value" not empty); tests for order of evaluation, fetch, filter enforcement; goldens updated; push.

**Out of scope:** Hooks, workflow.
