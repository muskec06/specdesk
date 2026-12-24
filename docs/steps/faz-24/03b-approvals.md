# Phase 24 / 03b — Approval by more than one person

**Goal:** A large order needs two signatures.

**Tasks**

- Spec: a transition may need several approvals, from any so many or from one of each of its roles; a condition decides when (e.g. from an amount on). One person counts once, whatever their roles.
- Who approved shows on the record and in the timeline; a change to the record afterwards takes the approvals back.
- API, MCP (an agent never approves, D-176), studio, text form, docs, an example.

**Done when:** tests cover two approvers at once, the same person twice and a change in between; a browser test approves an order in two steps.

**Out of scope:** drawing approval chains of any shape; escalation by time.
