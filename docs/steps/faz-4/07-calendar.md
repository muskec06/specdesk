# Phase 4 / 07 — Calendar view

**Goal:** Records on a calendar by a date or datetime field.

**Tasks**
- `calendar` view: `date_field` (+ optional `end_field`), month and week modes, title + color by a select field.
- Drag (and keyboard) to reschedule with PATCH + version; create on a day pre-fills the date.
- Range fetching through the query language (`field[gte]`/`[lt]`); UTC display per D-045.
- Text render: days with record lines.

**Done when:** jsdom tests for range queries, reschedule, create on day; golden; push.

**Out of scope:** Recurring events, resource views.
