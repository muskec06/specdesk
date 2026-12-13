# Phase 5 / 06 — Workflow in the UI

**Goal:** Users move records through their workflow from forms, lists and boards.

**Tasks**
- Form header: one button per allowed transition (primary for the first), disabled ones with their reason as a tooltip; confirm for transitions that set fields; errors at fields.
- Board on the workflow field: a drop runs the matching transition (no transition → not a drop target); purchase_order board becomes movable.
- Bulk bar: run a transition on selected rows (per-row results as in D-056).
- Status badges with fixed status colors + label (never color alone); timeline of transitions in History.

**Done when:** jsdom tests for form, board and bulk transitions; goldens; push.

**Out of scope:** Notifications.
