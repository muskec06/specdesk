# Phase 9 / 05 — Demo mode

**Goal:** A public demo of the purchasing app that cannot be abused and resets itself.

**Tasks**
- `serve --demo`: seeds sample data and demo users per role (one-click sign in on the login page), shows a demo banner, resets the database on a schedule.
- Guardrails: no studio writes or a per-visitor sandbox copy, upload and request rate limits, no outgoing email.
- Deploy recipe (compose file + docs) that works on any small VM.

**Done when:** demo mode tests green; the compose recipe runs in CI; push.

**Out of scope:** Choosing and paying for a host (asked in 09).
