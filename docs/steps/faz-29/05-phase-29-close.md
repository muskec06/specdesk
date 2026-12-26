# Phase 29 / 05 — Phase 29 close

**Goal:** Phase 29 is documented and the next phase is planned.

**Tasks**

- Evals of the new parts and the training build again (hook functions in faz-28/05: Haiku 1, Sonnet 4), security review of the phase, docs and changelog, phase-end report.
- Plan of phase 30, "Living dashboards" (proposed to the user on 2026-12-26 and taken; ideas from Power BI and PHPMaker), in
  this order:
  1. room in the start bundle (04 begins it);
  2. filters of a page: `filters` at its top (a period, a choice, a link) that all its blocks follow, kept in the address;
  3. a click on a bar or slice narrows the other blocks of the page;
  4. a cross table: a report with one group as its columns;
  5. running totals, and the same period of the year before;
  6. colours by rule in reports (a limit, a small bar in the cell).
- Candidates after it: a first spec from an existing database (`specdesk scaffold --from-db <url>`), then its data; editing
  in the list (a row in its place, several new rows); stacked bars and areas; from a year down to its months and days;
  a notice when a measure passes a limit; totals under a list; a pattern for a text; several fields unique together; a
  barcode or QR code on a record and its print.
- Not taken: generated code changed by hand (the spec is the source), a formula language like DAX, a data model over
  several sources, a free canvas (it breaks on a phone). A captcha from outside is for the user to decide.

**Done when:** the report is pushed and the next plan is in docs/steps.

**Out of scope:** new features.
