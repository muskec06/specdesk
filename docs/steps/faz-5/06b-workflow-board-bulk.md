# Phase 5 / 06b — Workflow on boards, lists and bulk

**Goal:** Users move records through their workflow from boards and lists.

**Tasks**
- Board on the workflow field: a drop runs the matching transition (no transition → not a drop target); purchase_order board becomes movable.
- Bulk bar: run a transition on selected rows (per-row results as in D-056).
- Status badges in lists and cards with the same colors as the form (06a).

**Done when:** jsdom tests for board and bulk transitions; goldens; push.

**Out of scope:** Notifications.
