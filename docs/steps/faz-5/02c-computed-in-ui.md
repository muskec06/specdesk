# Phase 5 / 02c — Computed and fetched values in the UI

**Goal:** Forms show computed values live and fill fetched values on pick.

**Tasks**
- UI form: live preview of computed fields with the same evaluator (client values are shown, never sent); fetched values fill when a link is picked.
- The compute plan moves to @specdesk/spec (browser-safe) and core re-exports it.
- Text render marks computed fields (`=`) so agents know they are not editable.

**Done when:** jsdom tests for live totals and fetch-on-pick; goldens; push.

**Out of scope:** Backfill of stored values (02d), hooks.
