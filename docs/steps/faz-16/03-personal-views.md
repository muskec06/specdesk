# Phase 16 / 03 — Personal list views

**Goal:** Each person shapes a list for their work and comes back to it.

**Tasks**
- A view = saved filter + columns (which, order, width) + density; per user, optionally
  shared (like saved filters). Platform table or extension of saved filters.
- A default view per user and object; the spec view stays the fallback.
- UI: column chooser (show, hide, reorder by keyboard and drag), "save as view",
  "reset to default"; views listed beside saved filters.
- Text render shows the view name and its columns.

**Done when:** tests for saving, sharing, defaults, unknown columns after a spec change
(dropped with a notice) pass; docs.

**Out of scope:** charts in views; views for kanban and calendar (later).
