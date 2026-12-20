# Phase 15 / 04b — Live updates: UI and replicas

**Goal:** Open lists, forms and timelines refresh when someone else changes a record.

**Tasks**
- UI: one EventSource per session; TanStack Query invalidation of the lists, forms,
  comments, assignments and activity a change touches; refetch all after a reconnect.
- A form someone else saved shows a "changed by" notice instead of overwriting the user's
  edits; i18n TR + EN.
- Reconnect with backoff; works behind the replicas proxy (deploy/replicas e2e extended:
  a write on one replica shows on the other).

**Done when:** component tests, the replicas e2e and docs.

**Out of scope:** Collaborative editing of one field, presence avatars.
