# Phase 28 / 02b — Counting linked records

**Goal:** A session knows how many seats are taken without a hook.

**Tasks**

- A field that counts or sums records linking here, with a filter (seats taken, open tickets), always right
  after changes, transitions, deletes, restores and imports, also when the link moves to another record.
- The same check for fields others may not read (SD048); filled for old records by the migration.
- The studio, `schema`, sample data and an eval task with a replay.

**Done when:** the training app of faz-27/05 needs no hook for the seats, and two people who confirm the last
seat at once do not both get it.

**Out of scope:** formulas over several objects.
