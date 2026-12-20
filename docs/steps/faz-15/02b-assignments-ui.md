# Phase 15 / 02b — Assignments in the UI

**Goal:** People see and change who works on a record, and find their own work.

**Tasks**
- Form header: assignees with due dates (overdue marked), assign (member picker, due date),
  mark done, remove; only for those allowed; keyboard; i18n TR + EN.
- An "Assigned to me" entry per object list (`_assigned=me`) and in the menu.
- `render --text`: assignees after the form title; lists show the active `_assigned` filter.

**Done when:** component and text tests pass; nightly ui-visual and smoke stay green; docs.

**Out of scope:** Timeline, live updates, workload reports.
