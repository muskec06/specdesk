# Phase 14 / 03b — Response headers and dependency checks

**Goal:** The browser gets a strict policy, and CI catches vulnerable or wrongly licensed dependencies.

**Tasks**
- Response headers: Content-Security-Policy for the UI (scripts and styles from the app only, app components included), frame-ancestors, referrer policy, nosniff; checked in a test and in the nightly browser run (no CSP violations).
- `pnpm audit --prod` in CI (fail on high and critical), with a documented allow list.
- Dependency license list checked against D-007 in CI.

**Done when:** headers tested, audit and license checks in CI and green; push.

**Out of scope:** An outside penetration test.
