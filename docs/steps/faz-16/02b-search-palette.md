# Phase 16 / 02b — Records in the command palette

**Goal:** Ctrl/Cmd+K finds records as well as commands.

**Tasks**
- The palette searches records (debounced, `source.search`) and shows them under the
  commands, grouped by object with "All N" to the object's list with `q=`; Enter opens.
- Recently opened records first when the box is empty (kept per user in the browser).
- i18n EN/TR; keyboard and screen reader labels.

**Done when:** tests for keys, grouping, recent records and "All N" pass.

**Out of scope:** saved searches; search in comments and files.
