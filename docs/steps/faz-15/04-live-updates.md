# Phase 15 / 04 — Live updates

**Goal:** Open lists, forms and timelines refresh when someone else changes a record.

**Tasks**
- Server-sent events endpoint per session (tenant and read permission filtered); events for
  record writes, comments and assignments, ids only (the client refetches).
- Across server processes through PostgreSQL LISTEN/NOTIFY (in PGlite: in process).
- UI: TanStack Query invalidation; a form someone else saved shows a "changed by" notice
  instead of overwriting the user's edits.
- Reconnect with backoff; works behind the replicas proxy (deploy/replicas e2e extended).

**Done when:** unit tests, a two-replica e2e (a write on one shows on the other) and docs.

**Out of scope:** Collaborative editing of one field, presence avatars.
