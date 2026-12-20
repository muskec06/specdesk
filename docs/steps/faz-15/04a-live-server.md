# Phase 15 / 04a — Live updates: server

**Goal:** Every committed change is announced to the signed-in users who may read it.

**Tasks**
- Writes announce record, comment and assignment changes in their transaction (PostgreSQL
  NOTIFY, sent on commit; PGlite the same in process); ids only.
- One LISTEN per server process, fanned out to Server-Sent Events at `/api/v1/_live`,
  filtered by tenant, app, read permission and own rows; keep-alive comments.
- Database `listen` for PGlite and node-postgres (dedicated connection, reconnect with
  backoff); OpenAPI and docs.

**Done when:** unit tests and a two-server test on one database pass; docs.

**Out of scope:** The UI (04b), the replicas e2e (04b), presence, collaborative editing.
