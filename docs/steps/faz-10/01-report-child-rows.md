# Phase 10 / 01 — Reports over child-table rows

**Goal:** A report can group and sum the rows of a child table (`lines.item`, `sum:lines.quantity`), joined to its parent's fields.

**Tasks**
- Spec: report `source: lines` (a table field) or dotted fields; VW codes for wrong mixes.
- Core aggregate over the child table joined to the parent, with the parent's row access.
- render --text, UI and API; a purchasing report of quantity per item.

**Done when:** purchasing and inventory have a child-row report with goldens; push.

**Out of scope:** Joins across links (only parent ↔ child).
