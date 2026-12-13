# Phase 5 / 09 — Business logic end to end

**Goal:** Prove Phase 5 on the purchasing example over HTTP and in a real browser.

**Tasks**
- ui-e2e: requester submits a request → approver approves (notification) → buyer creates the order from it (fetched prices, computed totals) → approves and sends via the board.
- Nightly smoke adds a transition and the notification bell; screenshots.
- Measure: `render --text` form size with actions; hook and transition latency in tests (server side).

**Done when:** Scenario, goldens and nightly smoke green; push.

**Out of scope:** New logic features.
