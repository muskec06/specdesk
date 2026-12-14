# Phase 8 / 06a — Report screen

**Goal:** People read, filter, drill into and export reports.

**Tasks**
- Report views appear as view tabs and open at `/<object>/views/<report>`.
- Grouped table: first-level groups collapsible with subtotals (count/sum/min/max; avg left blank), grand total row; the chart above when set.
- Filter bar (runtime filters, D-108); CSV export of the shown result.
- Drill down: a group row opens the list filtered to that group (view filter included; date groups as a range).
- Fake source runs reports in memory; UI tests: table, subtotals, collapse, chart, filter, drill-down link, export, TR.

**Done when:** UI tests green; push.

**Out of scope:** Studio editing (06b), scheduled report emails.
