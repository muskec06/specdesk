# Phase 4 / 04 — Kanban view

**Goal:** Records as cards in columns of a select field.

**Tasks**
- View model: columns from `group_by` options (order, labels, counts, WIP limit), cards with title + `card` fields, column filter via query language.
- React board: drag (pointer + keyboard: Space to lift, arrows, Space to drop) updates `group_by` with PATCH + version; conflict and permission errors return the card with a message.
- Readonly group fields (e.g. workflow status) make the board read-only until Phase 5 transitions.
- Text render: columns as sections with card lines.

**Done when:** jsdom tests for move, keyboard move, conflict and readonly; golden; push.

**Out of scope:** Swimlanes, card editing in place.
