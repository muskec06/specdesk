# Phase 9 / 05b — Demo sign-in, banner and deploy recipe

**Goal:** Visitors try the demo with one click; operators deploy it on any small VM.

**Tasks**
- Login page: one button per demo role when `GET /_demo` answers; shell banner "Demo — data resets in N min".
- `deploy/demo/docker-compose.yml` (specdesk `serve /app --demo`, optional Caddy for HTTPS by profile) and a docs page.
- CI runs the recipe and checks one-click login over HTTP; ui-smoke step for the demo login.

**Done when:** recipe runs in CI; UI tests green; push.

**Out of scope:** Choosing and paying for a host (asked in 09).
