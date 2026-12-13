# Phase 5 / 06a — Workflow in the form

**Goal:** Users move a record through its workflow from its form.

**Tasks**
- DataSource `transition(object, id, name, version)` (HTTP and node sources).
- Form header: one button per transition from the current state (primary for the first allowed), disabled ones with their reason as a tooltip; confirm for transitions that set fields; errors at fields; the form reloads after a run.
- Status badge for the workflow field in the form header (label + fixed status color, never color alone).
- History: transitions show as a timeline entry ("ran Approve") with their changes.

**Done when:** jsdom tests for form transitions (allowed, blocked, error); text golden unchanged or updated; push.

**Out of scope:** Board drops, bulk transitions, list badges (06b); notifications.
