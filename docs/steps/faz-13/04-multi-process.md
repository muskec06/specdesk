# Phase 13 / 04 — More than one server process

**Goal:** Two or more `specdesk serve` processes behind a load balancer behave like one.

**Tasks**
- Move in-memory state that must be shared to PostgreSQL: login failure limiter, per-key rate limit (D-142), demo write limit if kept.
- Check jobs, outbox and webhook draining for double work across processes (leases exist; add a test).
- Readiness waits for migrations; `serve --migrate` in two processes at once takes a lock.
- Docs: running several processes (compose example with two replicas and a proxy).

**Done when:** a test with two servers on one database shares a rate limit and runs a job once; the e2e compose example runs two replicas; push.

**Out of scope:** Kubernetes manifests, autoscaling.
