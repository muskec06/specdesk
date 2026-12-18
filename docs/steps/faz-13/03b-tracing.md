# Phase 13 / 03b — OpenTelemetry tracing

**Goal:** A slow request can be followed into its database queries.

**Tasks**
- Optional OpenTelemetry tracing (`OTEL_EXPORTER_OTLP_ENDPOINT`): one span per request with the database queries inside; off by default, dependency only when compatible with the license (D-007; the OpenTelemetry JS packages are Apache-2.0).
- The span carries the request id of 03a; the `traceparent` header of a caller is honoured.

**Done when:** a tracing test with an in-process collector sees a request span with query spans inside; docs; push.

**Out of scope:** Metrics through OpenTelemetry (03a serves Prometheus), log export, hosted dashboards.
