# Phase 5 / 07 — Notifications

**Goal:** People learn what needs them without leaving the app.

**Tasks**
- `sd_core.notifications` (tenant, user, title, link, read_at) + API (list, unread count, mark read).
- Spec `notify:` on transitions and hooks: to a role, a user field (`requester`, `owner`), or `$creator`; title from an expression; link to the record.
- Delivery interface with an in-app channel and an outbox table for email; no external mail service is wired (that needs a user decision).
- UI: bell with unread count in the header, list panel, mark read; text render of the inbox.

**Done when:** Core/API/UI tests; purchasing notifies approvers on submit and the requester on approve/reject; push.

**Out of scope:** Sending email, push notifications.
