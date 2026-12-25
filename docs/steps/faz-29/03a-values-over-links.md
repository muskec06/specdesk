# Phase 29 / 03a — Values over links

**Goal:** Reports, prints and public choices show the name behind a link without a copy.

**Tasks**

- `offer.show` may name `course.name` (with the checks for personal and limited fields).
- Reports group by, and prints show, a value over one or two links; who may not read it gets none.
- The studio offers them.

**Done when:** each works as every role may read it, and the loader refuses a path that leads nowhere.

**Out of scope:** lists, calendars, boards, page blocks and emails (03b); filters and measures over links.

**Done as:** `spec/far.ts` (`farField`, `fillFar`), `core/data/far.ts` (`joinFar`), D-285. Found on the way: a screen
with a link to an object that the reader's role may not read did not open at all; it does now, without the name.
