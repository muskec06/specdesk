# Phase 25 / 01 — Excel files in and out (from 23/04 and 24/01)

**Goal:** People open a list in Excel and get numbers and dates, not text.

**Tasks**

- First: the user's permission for the library the tests use to change a file (Apache-2.0, development only).
- Start from `wip/04-excel-files`: a zip reader and writer and the sheet parts in `packages/core/src/xlsx/`. Bring it up to date with main; its error code becomes DA021, its decision a new number.
- Export of lists and reports as .xlsx with typed cells, title row and widths; the same rights and limits as CSV.
- Import reads .xlsx too, with the same dry run; guards against zip bombs, formulas and outside links.
- Reports by mail can attach the file.

**Done when:** a file goes out, is changed by a spreadsheet library in a test and comes back; hostile files are refused.

**Out of scope:** charts and formulas in the file.
