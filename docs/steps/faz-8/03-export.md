# Phase 8 / 03 — Export

**Goal:** Any list the user can see can be downloaded with the same filter, sort and permissions.

**Tasks**
- API: `GET /api/v1/<object>?format=csv|json` streams all matching rows (no page limit, row-level rules applied); CSV uses field labels in the user's language as headers plus a `--names` option for field names.
- Links export the target's title, selects their value, money and dates in ISO form; child tables are left out (one file per object).
- UI: "Export" in the list toolbar (current filter and visible columns); CLI `specdesk data export <dir> <object> [--filter] [--format]`.
- Tests: CSV quoting, permission and own-row rules, 10 000 rows streamed without loading all in memory.

**Done when:** API, CLI and UI tests green; push.

**Out of scope:** XLSX (a later decision on a library), import (04).
