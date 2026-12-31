# Phase 42 / 04c — A column for each person

**Goal:** who works when.

**Tasks**

- `columns: <select or link field>` on a calendar: a third mode, the day, with one column for each value and one for records without; text form first, studio form, `check`.
- The history names a line by its first link or text beside its number. The entry of a change holds only what changed: read the name from the record, and mind erasing (`data/erase.ts`).

**Done when:** the clinic sees at a glance which vet is free at ten.

**Out of scope:** dragging to plan.

**Where:** `hourDay` and `hourSpan` in `packages/ui/src/model/calendar.ts` lay out any list of entries, so a column is one call; the table of hours in `app/calendar.tsx`; the calendar view in `packages/spec/src/view-schemas.ts` and `view-checks.ts`; `model/lines.ts` for the history.
