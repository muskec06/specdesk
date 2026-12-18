# Phase 13 / 04a — Shared state for several processes

**Goal:** Two or more `specdesk serve` processes on one database share limits and never do work twice.

**Tasks**
- Move in-memory state that must be shared to PostgreSQL: login failure limiter, per-key rate limit (D-142), demo write limit.
- Check jobs, outbox and webhook draining for double work across processes (leases exist; add a test).
- `serve --migrate` in two processes at once takes a lock; the second finds nothing to do.

**Done when:** a test with two servers on one database shares a rate limit and runs a job once; push.

**Out of scope:** The compose example with replicas and its docs (04b), Kubernetes, autoscaling.
