# Phase 30 / 01 — Room at the start

**Goal:** The new parts of this phase fit into the start without a higher limit.

**Tasks**

- The start is at 259 of 265 KB. Move out what the first screen does not need: the pages of sign-in, the form with its table editor, comments and assignments, dashboards (each its own chunk, fetched ahead when the app is idle).
- Nothing jumps: a screen that waits for its chunk shows its frame; offline has all chunks after the first visit, as now.
- Lower the limit in scripts/bundle-size.mjs to what is reached plus a little.

**Done when:** the start is under 245 KB and the browser scripts pass, the offline one included.

**Out of scope:** other looks; replacing a library.
