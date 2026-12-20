# Phase 15 / 05 — Agent proposals, approved by people

**Goal:** On real data an agent reads (records, comments, timeline) and may only propose a
change; a person with the right to make that change approves or rejects it (D-176).

**Tasks**
- Platform table for proposals (tenant, object, record or new, operation: insert, update,
  transition, comment; values; reason; proposed by; status; decided by and when).
- MCP `data` on a real database gains `propose` (same arguments as the write it stands for,
  plus a reason); nothing is written to the record. Tools list stays under its budget.
- API keys can be marked `agent`: such a key reads, and its writes become proposals.
- Approve applies the change as the approving person (their permissions, hooks, version
  check; a stale proposal is refused with a hint); reject keeps it with a note.
- UI: proposals on the record's timeline and an "Agent proposals" list; approve/reject with
  keyboard; text render; i18n TR + EN. The approver and the agent are both in the audit.
- An eval task: an agent triages records by proposals; run with the Sonnet subagent.

**Done when:** tests for propose, approve (with permissions and a stale version), reject and
agent keys pass; the eval runs; docs.

**Out of scope:** Agents writing without approval; bulk approve.
