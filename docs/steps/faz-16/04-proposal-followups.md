# Phase 16 / 04 — Phase 15 follow-ups

**Goal:** Close the gaps the Phase 15 report named.

**Tasks**
- Notify the people who may approve when a proposal arrives (inbox, and email by the
  existing outbox); one notice per proposal.
- Live updates with token auth: a short-lived stream ticket from `POST /_live/ticket`,
  passed in the EventSource URL.
- Approve or reject several proposals at once in the proposals page (each still checked).

**Done when:** tests for notices, ticket expiry and bulk decide pass; docs.

**Out of scope:** agents writing without approval (D-176).
