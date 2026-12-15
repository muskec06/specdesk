# Phase 9 / 05a — Demo mode (server)

**Goal:** `serve --demo` runs any app as a public demo that cannot be abused and resets itself.

**Tasks**
- `serve --demo`: in-memory database and files, sample data (core `sampleData`), one demo user per role, reset on a schedule (`DEMO_RESET_MINUTES`, default 60).
- Public `GET /api/v1/_demo` (roles, next reset) and `POST /api/v1/_demo/login {role}` (session for that role's user); both 404 outside demo mode.
- Guardrails: no studio, no email outbox, no API keys, write rate limit per address (429), upload cap.

**Done when:** demo mode tests green (seed, one-click login, reset, guardrails); push.

**Out of scope:** UI (05b), compose recipe and docs (05b), hosting (09).
