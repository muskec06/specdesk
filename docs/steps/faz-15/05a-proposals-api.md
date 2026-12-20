# Phase 15 / 05a — Agent proposals: platform, API, MCP, agent keys

**Goal:** On real data an agent reads (records, comments, timeline) and may only propose a
change; a person with the right to make that change approves or rejects it (D-176).

**Tasks**
- Platform table for proposals (tenant, object, record or new, operation: insert, update,
  transition, comment; values; reason; proposed by; status; decided by and when).
- MCP `data` on a real database turns insert, update, transition and comment into proposals
  (same arguments plus a reason); nothing is written to the record. Tools list stays under
  its budget.
- API keys can be marked `agent`: such a key reads, and may only propose.
- Approve applies the change as the approving person (their permissions, hooks, version
  check; a stale proposal is refused with a hint); reject keeps it with a note. The approver
  and the proposal are both in the audit.
- API routes `/_proposals`, OpenAPI, docs.

**Done when:** tests for propose, approve (with permissions and a stale version), reject and
agent keys pass; docs.

**Out of scope:** UI (05b); the eval (05b); agents writing without approval; bulk approve.
