# Phase 45 — handoff notes

### 01a-records-that-hang-together — done (285fa8e)
- What exists: `belongs: true` (spec, SD063), `askOwner`, `refuseNeeded`, `partsOf` (core/src/data/record-save.ts), `reopened` (copies.ts), DA025, PE004 for a record one reads and may not write.
- For the next step: `amendValues` (spec/src/copy.ts) says what a corrected record takes over; parts are not among it yet (01c).
- Run: `npx vitest run --project node packages/core/src/data/belongs.test.ts`
- Decision: D-403.

### 01b-seen-as-one — done (aa53a3e)
- What exists: `closedBy` of a form (ui/src/model/form-view.ts), `partsOf` there for the question before a delete, `belongs` in the studio's settings of a link, `closed with …` in `render --text`.
- For the next step: a form of a part loads its record (`FormData.owner`).
- Run: `npx vitest run --project ui packages/ui/src/app/belongs.test.tsx`

### 02-copies-that-know-their-link — done (5a94c49)
- What exists: `refetch: true` beside `fetch` (`fillFetched` in core/src/data/record-links.ts; the form does the same before the save), EX002 of `default: "= link.field"` says what to write, DV028 at the field that was changed (`recount` in rollups.ts).
- For the next step: a typed value stays only when it came with the link.
- Run: `npx vitest run --project node packages/core/src/data/refetch.test.ts`
- Also: the review of 01 found eight faults (one: a record with limited totals could not be deleted); all are mended in 5c9a673.
