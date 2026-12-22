# Phase 17 / 01 — Checks before a proposal, and `q`

**Goal:** A proposal that cannot work is refused when it is made, not when it is approved.

**Tasks**
- `propose` checks field names and values of insert and update against the spec (unknown,
  readonly, computed, wrong type) with the codes of the record service; permissions, hooks and
  the version stay with the approval.
- A field named `q` (reserved by search) gets a code and a hint in `specdesk check`; other
  reserved list parameters are checked the same way if they are not yet.
- A failed proposal tells the agent the known field names in one line.

**Done when:** tests for both pass through the API and MCP; the `find-records` replay is green; docs.

**Out of scope:** running hooks at propose time.
