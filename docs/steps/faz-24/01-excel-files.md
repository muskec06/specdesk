# Phase 24 / 01 — Excel files in and out (from 23/04)

**Goal:** People open a list in Excel and get numbers and dates, not text.

**Tasks**

- Start from `wip/04-excel-files`: a zip reader and writer and the sheet parts in `packages/core/src/xlsx/`, not wired, compiled or tested. Bring it up to date with main; its error code becomes DA019, its decision a new number.
- Export of lists and reports as .xlsx with typed cells, title row and widths; the same rights and limits as CSV.
- Import reads .xlsx too, with the same dry run; guards against zip bombs, formulas and outside links.
- Reports by mail can attach the file.

**Done when:** a file goes out, is changed by a spreadsheet library in a test and comes back; hostile files are refused.

**Out of scope:** charts and formulas in the file.
