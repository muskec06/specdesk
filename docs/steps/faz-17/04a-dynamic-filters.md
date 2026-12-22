# Phase 17 / 04a — Filters that know the user, the time and the record

**Goal:** Gaps 1, 2 and 8 of examples/helpdesk/README.md.

**Tasks**
- Query language: `$user` for user links and a current-time value with offsets for date and
  datetime, resolved on the server, the fake source and the text render alike.
- Link filters take `{field}` of the same record: picker, `checkLinks` (DV013) and changes of
  that field; related lists by a shared link field if it fits.
- `specdesk check` validates the values of every filter, so nothing is skipped silently.

**Done when:** helpdesk: my tickets, overdue without flag or job, contact filter without the hook; tests.

**Out of scope:** access rules (04b).
