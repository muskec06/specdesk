# Phase 15 / 03b — Activity timeline: UI and page block

**Goal:** People read what happened to a record in one place, and see recent activity on
dashboards.

**Tasks**
- UI: the timeline replaces the separate history view on the form (field changes with
  labels and formatted values, transitions, comments, assignment events; "older" paging);
  text render; i18n TR + EN.
- A `timeline` page block (Phase 12 blocks) for dashboards: recent activity of an object,
  each event linking to its record.

**Done when:** component, text and block tests pass; nightly ui-visual and smoke stay green;
docs.

**Out of scope:** Live updates, activity across apps.
