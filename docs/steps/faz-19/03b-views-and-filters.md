# Phase 19 / 03b — View types in the studio

**Goal:** Every view type can be made and edited in the studio.

**Tasks** (`PLANNED` 03b in packages/ui/src/app/studio-coverage.test.ts)
- Views of an object that has no views file: the studio lists views only of objects that have one, so
  a new object cannot get a board, a report or a form layout (found by hand in 02).
- New view of any type, not only list and report; editors for calendar, master-detail and print.
- Board: `color_by` and `limits`. Menu: `hidden`. Gallery pictures: `alt` and `to`.
- Filters in words moved to 03c.

**Done when:** `PLANNED` in the test is empty.

**Out of scope:** a studio for phones; several people editing the same file at once.
