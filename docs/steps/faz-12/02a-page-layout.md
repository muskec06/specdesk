# Phase 12 / 02a — Page layout

**Goal:** Dashboards and pages are laid out like designed screens, not a column of blocks.

**Tasks**
- Page grid: `columns` (1–4) on a page, `span` (and `span_md` for tablets) on a block; blocks flow and stack on phones.
- Grouping: `section` (title, description, collapsible), `tabs` with blocks inside, `card` styling per block or section.
- Page header: title, subtitle, optional cover image or accent band, header actions (links to views, `new` record buttons).
- `render --text` shows the grid as rows of `[span]` cells and tabs as headings; the studio page editor renames `width` to `span` and shows sections and tabs read-only (editing them is 02b).
- VW codes for spans that exceed columns, empty tabs, unknown layout keys.

**Done when:** examples/purchasing overview uses a 3-column layout with a header and tabs; text dump and UI tests cover grid, tabs and phone stacking; push.

**Out of scope:** Free drag-and-drop canvas positioning (pixel coordinates).
