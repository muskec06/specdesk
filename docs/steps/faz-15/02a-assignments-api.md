# Phase 15 / 02a — Assignments: data, API and reminders

**Goal:** A record can be given to people with a due date, and each person finds their work.

**Tasks**
- Platform table `sd_core.assignments` (record, assignee, by, due date, done, removed,
  reminded), platform schema 9; one open assignment per record and person.
- API under `/api/v1/:object/:id/_assignments`: list, assign (update permission on the
  record; the assignee must be a member who may read it), change the due date, mark done
  (the assignee or whoever may update), remove (whoever may update). Codes in reference-codes.
- The assignee is notified on assign; a system job `sd:assignment-reminders` (daily) notifies
  each open overdue assignment once.
- List filter `_assigned=me` (records with an open assignment of the caller) in the API and
  the record service; saved filters keep it.
- OpenAPI, docs page.

Split from 02 (too large for one session): the UI is 02b.

**Done when:** tests for permissions, notification, the filter and the reminder job pass; docs.

**Out of scope:** UI (02b); timeline, live updates, workload reports.
