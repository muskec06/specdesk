# Phase 3 / 08 — UI end-to-end

**Goal:** Prove the UI with the purchasing flow.

**Tasks**
- jsdom scenario over the HTTP adapter (server via inject or a real port): login as requester, create a request with lines, buyer creates an order, permission-limited navigation.
- Text render goldens for the main purchasing screens (list + form per object).
- Nightly Playwright smoke: start `specdesk serve --migrate` on a temp PGlite, sign in, open a list and a form; screenshot artifact.
- Accessibility pass (labels, focus order, contrast of tokens) noted in the phase report.

**Done when:** Scenario and goldens green; nightly smoke green once; push.

**Out of scope:** Visual regression testing.
