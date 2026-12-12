# Phase 2 / 08 — API end-to-end and performance

**Goal:** Prove the API with the purchasing flow and measure it.

**Tasks**
- Scenario over HTTP (inject): admin setup, requester creates a request, buyer orders, approver approves; permission denials checked.
- Performance: 100k orders seeded by SQL; list page with filter + sort through the server; log time; index advice recorded (spec `index: true` on sort fields in the example).
- Optional nightly CI job with a real PostgreSQL service running the scenario against `pg` (D-011 allows Actions).

**Done when:** Scenario green; perf line in the phase report; push.

**Out of scope:** UI.
