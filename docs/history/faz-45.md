# Phase 45 — handoff notes

### 01a-records-that-hang-together — done (285fa8e)
- What exists: `belongs: true` (spec, SD063), `askOwner`, `refuseNeeded`, `partsOf` (core/src/data/record-save.ts), `reopened` (copies.ts), DA025, PE004 for a record one reads and may not write.
- For the next step: `amendValues` (spec/src/copy.ts) says what a corrected record takes over; parts are not among it yet (01c).
- Run: `npx vitest run --project node packages/core/src/data/belongs.test.ts`
- Decision: D-403.
