# Phase 29 / 05 — Phase 29 close

**Goal:** Phase 29 is documented and the next phase is planned.

**Tasks**

- Evals of the new parts and the training build again (hook functions in faz-28/05: Haiku 1, Sonnet 4), security review of the phase, docs and changelog, phase-end report.

- Candidates for the next phase, found by looking at PHPMaker (a generator for PHP apps), those that fit a spec:
  - `specdesk scaffold --from-db <url>`: a first spec from the tables of an existing database, then its data;
  - editing in the list: a row in its place, several new rows at once;
  - a cross table: a report with one group as its columns;
  - small ones: totals under a list, a pattern for a text, several fields unique together, a barcode or QR code on a
    record and its print.
  Not taken: generated code that is changed by hand (the spec is the source). A captcha from outside is for the user
  to decide.

**Done when:** the report is pushed and the next plan is in docs/steps.

**Out of scope:** new features.
