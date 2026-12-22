# Phase 17 / 04b1 — Permissions by row value

**Goal:** The row half of gap 3 of examples/helpdesk/README.md (04b was split in two).

**Tasks**
- `where: <filter>` beside `only: own` in a permission, checked by `specdesk check`.
- Applied in every read path: get, list, search, aggregate, reports, exports, history, timeline,
  live, files, assignments, comments, proposals; and in link keys and links written by a user.
- A record written by a user must still meet the rule that let them write it.
- Studio and MCP show the rule; a test per path.

**Done when:** helpdesk drops `published_article`; no path leaks a row outside the rule.

**Out of scope:** field permissions (04b2); permissions by expression over linked records.
