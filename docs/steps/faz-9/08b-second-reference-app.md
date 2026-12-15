# Phase 9 / 08b — Second reference app, built by an agent

**Goal:** Test that the core is domain-neutral on a second real domain, not only purchasing.

**User decision (2026-12-15):** add this check before release.

**Tasks**
- A subagent builds `examples/inventory` (warehouses, items from a package or own,
  stock moves with lines, a stock balance report, a transfer workflow, a dashboard) from a
  written brief, only through MCP tools; record calls, tokens and every manual fix.
- Every gap found in the spec language, tools or guide goes to a list; fix small ones in
  this step, larger ones become steps of the next phase.
- The app gets check, render goldens (few) and a db test; it does not replace purchasing
  as the main fixture.

**Done when:** examples/inventory checks, migrates and renders; the build log and the gap
list are in the report; push.

**Out of scope:** Accounting/valuation logic; making inventory a polished product.
