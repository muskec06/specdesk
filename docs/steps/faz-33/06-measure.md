# Phase 33 / 06 — Measure

**Goal:** The numbers of the phase are measured, not hoped for.

**Tasks**

- `scripts/load-signals.mjs` on real PostgreSQL: 1,000 keys, one update a second each, 20 clients that follow all of them; one process, then two. Writes `load-out/signals.md` as `load.mjs` does; a summary goes into the phase report. The nightly run repeats a short one.
- Processor time, memory, bytes for each client, time from sending to arriving (p50, p95, p99), beside saves of records and without them.
- Goals: p95 at most 500 ms with one process and 1 s across two; at most a quarter of one core; memory flat over ten minutes; saves not more than 10% slower.

**Done when:** the goals are met, or the report says which is not and what the limit is, and the docs name the limit.

**Out of scope:** more than two processes; more than 5,000 keys.
