# Phase 28 / 02a — Reaching linked records

**Goal:** The hooks that copy a price or a person over a link are not needed.

**Tasks**

- `fetch` over two links, with the same check for fields others may not read (SD048).
- A row rule through a link (`trainer.user=$user`), decided the same in the database and on one record.
- The studio offers both; the first screen of a form fills a value over two links.

**Done when:** the training app of faz-27/05 needs no hook for the price and for own sessions.

**Out of scope:** counts and sums of linked records (02b), filters of people over links.
