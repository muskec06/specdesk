# Phase 15 / 05b — Agent proposals: UI and eval

**Goal:** People see and decide agent proposals where they work.

**Tasks**
- UI: proposals on the record's timeline (proposed, approved, rejected events) and an
  "Agent proposals" page; approve/reject with keyboard; a rejected one takes a note; text
  render; i18n TR + EN. Live updates refresh them (a `proposal` live kind).
- Data source and fake source: list, approve, reject.
- An eval task: an agent triages records by proposals on a real database; run with the
  Sonnet subagent.

**Done when:** component tests for listing, approving, a stale approval and rejecting pass;
the render shows open proposals; the eval runs; docs.

**Out of scope:** Agents writing without approval; bulk approve.
