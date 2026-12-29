# Phase 36 / 02 — Records one can name

**Goal:** Nobody has to copy a UUID: a record has a number or a title wherever it is asked for or shown.

**Tasks**

- An object without `naming`: lists and headings show the title in place of a cut UUID; `scaffold` offers `naming`.
- `naming` added later: `db apply` says that old records have none, and a command gives them numbers in the order they were made, history included.
- `data transition`, `data attach` and MCP `data` take a title when only one record has it, and say which ones when several do; `data export` may write `id`.

**Done when:** the example of the acceptance run (attach a photo to "Deck 2") works as written, and an app that gets `naming` after 100 records has numbers for all.

**Out of scope:** changing numbers that were given.
