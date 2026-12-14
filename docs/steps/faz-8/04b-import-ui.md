# Phase 8 / 04b — Import dialog

**Goal:** People import a CSV from the list screen and see the problems before anything is written.

**Tasks**
- Import dialog on the list (create permission): choose a file, column mapping preview (CSV header → field, unknown columns marked), insert or upsert by a unique field.
- Dry run first: located errors by row and field; "Import" only when the dry run is clean; the list reloads after.
- i18n TR + EN; `render --text` unaffected.
- Tests with the fake source: mapping preview, errors shown, import after a clean dry run.

**Done when:** UI tests green; push.

**Out of scope:** Child table import, editing cells in the dialog.
