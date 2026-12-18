# Phase 12 / 02b — Page layout in the studio

**Goal:** The studio page editor edits the layout of 02a, so no one has to open the source
to change columns, spans, sections or tabs.

**Tasks**
- Page settings: `columns` and the header (subtitle, band or cover, actions as `label | to`
  lines).
- Block settings: `span`, `span_md` and `card` on kpi, chart and list blocks.
- Sections: label, description, columns, collapsible/collapsed and card, plus the blocks
  inside the section (add, move, remove, edit with the same block card).
- Tabs: add, rename, reorder and remove tabs, and edit each tab's blocks.
- The preview shows the `row:` / tab text of 02a. VW012–VW014 appear on the right card.

**Done when:** a UI test builds a section with two blocks and a two-tab block from scratch
and saves them; the cli studio golden covers the ops; push.

**Out of scope:** Drag and drop. Nesting sections inside tabs.
