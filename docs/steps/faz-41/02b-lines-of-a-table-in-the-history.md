# Phase 41 / 02b — Lines of a table in the history

**Goal:** `--dry-run` and the history say what changed in the lines of a table, not `2 -> 2`.

**Why:** the acceptance run of phase 40; split from 02, because it touches all that reads the history.

**Tasks**

- The entry of a change says which lines came, went and changed, and their values before and after, next to the two numbers (D-035).
  A limit holds for long tables; an entry of before reads as it did.
- What reads or rewrites `sd_core.audit.changes` knows it: erasing personal data (`data/erase.ts`, `personal.ts`), rights on
  fields, new names of the fields of a table (`renameAudit`), old names of options, undo of an import, `db move`.
- Shown by the activity of a record, `render --text`, pages with changes, `data … --dry-run` and proposals, in both languages.
- Measured: a save of a record with 500 lines, and the size of its entry.

**Done when:** `db move` of an option in a table reads as the line and its two values, and nothing personal stays behind after erasing.

**Out of scope:** what lines looked like before this step.
