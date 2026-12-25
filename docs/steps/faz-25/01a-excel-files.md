# Phase 25 / 01a — Excel files in and out (from 23/04 and 24/01)

**Goal:** People open a list in Excel and get numbers and dates, not text.

**Tasks**

- The library the tests use to change a file (`@e965/xlsx`, Apache-2.0, development only).
- Start from `wip/04-excel-files`: a zip reader and writer and the sheet parts in `packages/core/src/xlsx/`.
- Export of lists as .xlsx with typed cells, title row and widths; the same rights as CSV.
- Import reads .xlsx too, with the same dry run; guards against zip bombs, formulas and outside links.

**Done when:** a file goes out, is changed by a spreadsheet library in a test and comes back; hostile files are refused.

**Out of scope:** reports (01b); charts and formulas in the file.
