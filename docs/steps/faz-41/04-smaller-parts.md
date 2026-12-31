# Phase 41 / 04 — Smaller parts

**Goal:** a change costs less reading: no source file over about 1,200 lines.

**Why:** `core/src/data/records.ts` has 3,000 lines, `ui/src/model/source.ts` 2,000, `ui/src/model/views.ts` 1,900. Every step that touches a
write reads through the first.

**Tasks**

- `records.ts` by what it does: reading, the write, rules (`askRules`, `askOthers`), corrections and approvals, deleted ones.
  Split this step (04a, 04b) if one session is not enough.
- `source.ts`: types apart from the HTTP source. `views.ts`: list and form apart.
- Nothing changes for who uses it: no test is changed but for its imports; sizes of the packages stay.

**Done when:** all tests, goldens and breaks are as before.

**Out of scope:** new behaviour, mending what is found on the way (note it).
