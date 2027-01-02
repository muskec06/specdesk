# Phase 47 / 02e — Rates in percent

**Goal:** a rate of 0.05 reads `5%` and is typed as `5`.

**Tasks**

- `format: percent` on a `decimal`: stored as the fraction, so formulas stay as they are; shown in percent in lists, forms, reports, prints, exports for people and the text render, in the language of the reader.
- Typed in percent in forms, rows and cells; a paste and an import take `5%` and `0.05`, a filter means the same as the screen.
- `check` refuses it on other types and warns when the scale is too small for the percent.

**Done when:** the rates of a contract are typed and read in percent, and every amount is the same as before.

**Out of scope:** permille, units of other numbers.
