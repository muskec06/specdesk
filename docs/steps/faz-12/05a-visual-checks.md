# Phase 12 / 05a — Visual checks: screenshots and accessibility

**Goal:** Every main screen is captured in both modes and two widths, and checked by axe.

**Tasks**
- `scripts/ui-visual.mjs`: a demo server with sample data; login, home, list, form, board,
  calendar, report, dashboard and a custom page in light and dark at 1280 and 390 px;
  screenshots to visual-out/, axe-core on each, a summary table.
- Fail on serious or critical axe issues; fix the ones found now.
- Nightly job `ui-visual` that uploads the screenshots ("before" set for 05b/05c).

**Done when:** the script runs green in the container with zero serious issues; push.

**Out of scope:** The design checklist and motion (05b), charts (05c).
