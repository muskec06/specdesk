# Phase 28 / 02 — Counting and reaching linked records

**Goal:** The hooks that every new app writes again are not needed.

**Tasks**

- A field that counts or sums records linking here, with a filter (seats taken, open tickets), always right
  after changes, deletes and imports.
- `fetch` over two links, with the same check for fields others may not read (SD048).
- A row rule through a link (`trainer.user=$user`), decided the same in the database and on one record.

**Done when:** the training app of faz-27/05 needs no hook for seats, price and own sessions.

**Out of scope:** formulas over several objects.
