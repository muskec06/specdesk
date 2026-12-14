# Phase 9 / 02 — Production settings

**Goal:** `serve` is safe and observable in production.

**Tasks**
- Settings from the environment with one table in the docs: PORT, HOST, DATABASE_URL, FILES_DIR, PUBLIC_URL (secure cookies), LOG_LEVEL, TRUST_PROXY; `serve --print-config` shows them without secrets.
- `GET /api/v1/_health` (database reachable, spec loaded, version) and graceful shutdown (drain requests, stop jobs, close the pool).
- JSON request logs (no bodies, no tokens); startup line with app, version and pending migrations.
- First-run bootstrap: `specdesk admin init <dir> --email --tenant` (tenant + admin user + password printed once) usable inside the container.

**Done when:** tests for config parsing, health and shutdown green; push.

**Out of scope:** Metrics backends, SSO.
