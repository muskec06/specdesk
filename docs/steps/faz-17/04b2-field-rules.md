# Phase 17 / 04b2 — Permissions by field

**Goal:** The field half of gap 3 of examples/helpdesk/README.md.

**Tasks**
- Fields a role cannot read or cannot write, in the same paths as 04b1 plus filters, sorts,
  groups, measures, search fields, link titles, exports, prints, history, proposals and forms.
- Child table fields when it fits; a security step needs a test per path.

**Done when:** helpdesk drops `ticket_note` (an internal field instead) and requesters cannot set
priority, assignee or due time; no path leaks a hidden field, also not by filtering on it.

**Out of scope:** permissions by expression over linked records.
