# Phase 24 / 03 — Approval by more than one person

**Goal:** A large order needs two signatures, and an approver on holiday does not stop the work.

**Tasks**

- Spec: a transition may need several approvals, from any so many or from all of the roles named; a condition decides when (e.g. from an amount on). One person counts once, whatever their roles.
- Who approved shows on the record and in the timeline; a change to the record afterwards takes the approvals back.
- States whose records are locked, in the spec: most agent runs of `correct-invoice` wrote a hook for that (23/06). Transitions, corrections and comments still work.
- A person names a stand-in for some days; what the stand-in does is recorded as theirs, on behalf of the other.
- My work lists what waits for one's approval. API, MCP (an agent never approves, D-176), studio, text form, docs.

**Done when:** tests cover two approvers at once, the same person twice, a change in between and a stand-in; a browser test approves an order in two steps.

**Out of scope:** drawing approval chains of any shape; escalation by time.
