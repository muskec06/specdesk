# Phase 15 / 03 — Activity timeline

**Goal:** One timeline per record: changes (audit), transitions, comments and assignments.

**Tasks**
- API that merges the record's audit rows, transitions, comments and assignment events in
  time order, paged; field changes shown with labels, values the reader may not see hidden.
- UI: the timeline replaces the separate history view on the form; text render; i18n.
- A `timeline` page block (Phase 12 blocks) for dashboards: recent activity of an object.

**Done when:** the merge, the field hiding and the block are tested; docs.

**Out of scope:** Live updates, activity across apps.
