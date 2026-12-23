# Phase 21 / 04c — Many users at once

**Goal:** Know how many people one server process serves, measured and not guessed.

**Tasks**

- `scripts/load.mjs`: 10, 50 and 200 signed-in clients at once on the bench data (100k orders) in PostgreSQL, a mix of lists, forms, searches, reports and saves, with open live streams; about a minute each.
- Report p50, p95, errors and requests a second per step; no lost or doubled write.
- Fix what breaks first if it is small (pool size, a slow query); else record it.
- In the nightly run beside the bench, reported but not failing at first.

**Done when:** docs/site/deploy.md states the measured numbers and how to repeat them; push.

**Out of scope:** several servers, millions of rows.
