# Phase 22 / 04 — Tree view

**Goal:** Records that belong under each other are shown so: departments, categories, accounts.

**Tasks**

- View type `tree` for an object with a link to itself: `parent`, `columns`, `sort`; levels load when opened.
- No record under itself or its own children: refused by the server with a code, for every way of writing.
- Row rules hold: a record whose parent the reader may not see stands at the top.
- Text form, studio editor, coverage test, docs, an example.

**Done when:** a tree of 10k records opens its first level under 200 ms; a loop is refused also when two people write at once.

**Out of scope:** moving by drag; sums over branches.
