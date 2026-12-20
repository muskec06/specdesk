# Phase 15 / 03a — Activity timeline: API

**Goal:** One timeline per record: changes (audit), transitions, comments and assignments.

**Tasks**
- API that merges the record's audit rows, transitions, comments and assignment events in
  time order, paged; values the reader may not see hidden (fields hidden in the spec).
- The same for a whole object (recent activity of the records the caller may read), for the
  dashboard block in 03b.
- OpenAPI, error code for a bad cursor, docs page.

**Done when:** the merge, the field hiding and the paging are tested; docs.

**Out of scope:** UI and the page block (03b), live updates, activity across apps.
