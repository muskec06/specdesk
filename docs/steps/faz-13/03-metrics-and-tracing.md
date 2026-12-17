# Phase 13 / 03 — Metrics and tracing

**Goal:** An operator sees how the server is doing without reading logs.

**Tasks**
- `/metrics` in Prometheus text format (off unless `METRICS=true`, optional bearer token): request count and duration by route and status, database pool, job runs, outbox queued/failed, webhook deliveries.
- Optional OpenTelemetry tracing (`OTEL_EXPORTER_OTLP_ENDPOINT`): one span per request with the database queries inside; off by default, dependency only when compatible with the license (D-007).
- Request id in logs and in the `x-request-id` response header.

**Done when:** a test scrapes `/metrics` after a few requests and sees the counters; tracing test with an in-process collector; docs; push.

**Out of scope:** Hosted dashboards, alert rules.
