# Phase 42 / 04b — A week with hours

**Goal:** who works when, on one screen.

**Tasks**

- A calendar by week with hours, a column for each person or room when the view says so; overlapping ones side by side; text form first.
- The history names a line by its first link or text beside its number. The entry of a change holds only what changed: read the name from the record, and mind erasing (`data/erase.ts`).

**Done when:** the clinic's week by vet reads at a glance, on a phone day by day.

**Out of scope:** dragging to plan.

**Where:** `packages/ui/src/model/calendar.ts` (`calendarView`, `toEvent`), `app/calendar.tsx`, `text/render.ts` (`renderCalendar`), the calendar view in `packages/spec/src/view-schemas.ts` and `view-checks.ts`; `model/lines.ts` for the history.
