# Phase 3 / 07 — Link picker and child table editor

**Goal:** Edit links and child rows without leaving the form.

**Tasks**
- Link picker: search the target by title field / record_name (`like`), keyboard selection, shows the title; `to: user` picks tenant members.
- Child table editor: grid with add, remove and reorder rows; widgets per child field; row errors (`object.table[i].field`) at the cell.
- Computed child values shown read-only (computing them is Phase 5).

**Done when:** jsdom tests for picking, row editing and row errors; push.

**Out of scope:** Inline creation of linked records.
