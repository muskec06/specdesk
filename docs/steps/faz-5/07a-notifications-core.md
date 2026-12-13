# Phase 5 / 07a — Notifications: core, spec and API

**Goal:** Transitions and hooks can tell people that something needs them.

**Tasks**
- `sd_core.notifications` (id, tenant, user, app, object, record, title, link, created_at, read_at) and `sd_core.outbox` (email channel, not sent).
- Spec `notify:` on transitions: `[{to: <role> | <user link field> | $creator, title: "<text with {field}>"}]`; checks (unknown target, unknown placeholder).
- Delivery interface (`Notifier`): in-app channel writes notifications, email channel writes the outbox; runs inside the transition transaction; the acting user is not notified.
- Hooks: `ctx.notify(to, title)`.
- API: `GET /_notifications` (unread first, limit), `GET /_notifications/count`, `POST /_notifications/:id/read`, `POST /_notifications/read-all`; OpenAPI.
- purchasing: submit notifies approvers; approve/reject notify the requester (`$creator`).

**Done when:** Core and API tests; push.

**Out of scope:** UI bell and inbox (07b), sending email.
