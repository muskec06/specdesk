# Phase 14 / 04a — Real services in the nightly e2e

**Goal:** OIDC, metrics and tracing are proven against real open-source servers, not only mocks.

**Tasks**
- Nightly e2e with Keycloak in Docker (realm import, one user): sign-in through the UI login button in a browser.
- Prometheus in Docker scrapes `/metrics` with METRICS_TOKEN; an OpenTelemetry collector receives a request trace with its database spans.

**Done when:** the nightly e2e passes against all three; push.

**Out of scope:** Hosted services or accounts; tracing jobs and outbox sends (04b).
