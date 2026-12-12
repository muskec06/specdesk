# Phase 2 / 05 — REST server

**Goal:** packages/server: a Fastify app that serves any spec as a REST API (D-004, D-032).

**Tasks**
- `createServer({ db, model })`: `GET/POST /api/v1/<object>`, `GET/PATCH/DELETE /api/v1/<object>/:id`, `GET /api/v1/<object>/:id/history`, `GET /api/v1/_spec` (canonical model).
- Auth: `Authorization: Bearer <token>` or session cookie → `Ctx` via `resolveToken`; tenant from the token's membership.
- Errors: `{ errors: [{ target, code, message, hint }] }`; HTTP status by code family (DV/QL 422, PE 403, DA003 404, DA004 409, auth 401).
- PATCH requires `version` (body) or `If-Match`.
- `specdesk serve <dir> [--pglite <path>] [--port]` (applies migrations first with `--migrate`).
- Tests with `fastify.inject` (no network).

**Done when:** CRUD over HTTP tests green; push.

**Out of scope:** OpenAPI (06), login endpoints (07), UI.
