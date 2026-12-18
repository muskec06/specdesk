# Phase 13 / 04b — Running replicas

**Goal:** An operator can copy a working setup with two specdesk replicas behind a proxy.

**Tasks**
- Compose example (deploy/replicas/): PostgreSQL, two specdesk replicas (`--migrate` on both), a proxy that spreads requests and passes `X-Forwarded-*` and `x-request-id`.
- Readiness: the proxy sends traffic only to replicas whose `/api/v1/_health` answers ok.
- Docs: "Several processes" in deploy.md — what is shared (sessions, limits, jobs, outbox, backups), what is per process (metrics counters), sticky sessions not needed.
- CI: the nightly job starts the example and checks that both replicas answer and a login works through the proxy.

**Done when:** the example runs in the nightly job; docs; push.

**Out of scope:** Kubernetes manifests, autoscaling, TLS termination (left to the operator's proxy).
