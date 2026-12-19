# Phase 15 / 02 — Assignments

**Goal:** A record can be given to people with a due date, and each person sees their work.

**Tasks**
- Platform table for assignments (record, assignee, by, due date, done); assign, unassign,
  mark done through the API; who may assign follows write permission on the record.
- The assignee is notified; an overdue reminder runs as a system job.
- `assigned_to:me` filter in lists and the API; an "Assigned to me" entry in the menu.
- UI: assignees on the form header; text render.

**Done when:** tests for permissions, notification, filter and the overdue job pass; docs.

**Out of scope:** Timeline, live updates, workload reports.
