# Phase 14 / 04b — Trace job runs and outbox sends

**Goal:** Work that does not start from a request shows up in traces too (open since faz-13/03b).

**Tasks**
- A span per scheduled job run (system jobs included) and per outbox send (email, webhook), with their database statements inside and errors marked.
- An outgoing webhook carries `traceparent`, so the receiver can join the trace.
- Tests against the in-process collector; the 04a e2e checks one job span.

**Done when:** spans tested; e2e checks a job span; push.

**Out of scope:** Metrics changes; tracing inside the browser.
