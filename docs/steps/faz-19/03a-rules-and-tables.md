# Phase 19 / 03a — Rules, checks and child tables in the studio

**Goal:** The studio edits what decides how a record behaves.

**Tasks** (`PLANNED` 03a in packages/ui/src/app/studio-coverage.test.ts)
- Child table columns (`fields` of a table field): add, edit, move and remove, like the fields above.
- Workflow transitions: `if`, `require` and `set`.
- Form view: `rules` (`show_if`, `require_if`) and `related` lists.
- Move each key from `PLANNED` to `EDITED` in the test.

**Done when:** no key is planned for 03a; each editor has a test that saves through the draft.

**Out of scope:** the view types of 03b; hooks (they are code).
