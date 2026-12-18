# Phase 13 / 03a — Metrics and request ids

**Goal:** An operator sees how the server is doing without reading logs.

**Tasks**
- `/metrics` in Prometheus text format (off unless `METRICS=true`, optional bearer token `METRICS_TOKEN`): request count and duration by route and status, database pool, job runs, outbox queued/failed, webhook deliveries.
- Request id in logs and in the `x-request-id` response header.

**Done when:** a test scrapes `/metrics` after a few requests and sees the counters; docs; push.

**Out of scope:** Tracing (03b), hosted dashboards, alert rules.
