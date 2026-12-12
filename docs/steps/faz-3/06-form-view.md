# Phase 3 / 06 — Form view

**Goal:** Create, edit and delete records with clear errors.

**Tasks**
- Widgets per field type (text, longtext, int, decimal, money, bool, date, datetime, select, attachment placeholder); readonly and computed shown read-only.
- Create and edit with PATCH + version; version conflict (DA004) offers reload; delete with confirm.
- API errors (DVxxx, DA0xx, PE001) shown at their field or at the top; all issues at once.
- Dirty guard on leave; Ctrl/Cmd+S saves; history panel from `/history`.

**Done when:** jsdom tests for create, edit, conflict, errors and delete; push.

**Out of scope:** Link picker and child tables (07), workflow buttons (Phase 5).
