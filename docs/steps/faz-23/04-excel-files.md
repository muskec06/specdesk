# Phase 23 / 04 — Excel files in and out

**Goal:** People open a list in Excel and get numbers and dates, not text.

**Tasks**

- Export of lists and reports as .xlsx with typed cells, title row and widths; the same rights and limits as CSV.
- Import reads .xlsx too, with the same dry run; guards against zip bombs, formulas and outside links.
- Reports by mail can attach the file.
- A library only when its license fits (D-007) and it stays on the server; otherwise a small writer of our own.

**Done when:** a file goes out, is changed by a spreadsheet library in a test and comes back; hostile files are refused.

**Out of scope:** charts and formulas in the file.
