# Phase 30 / 05b — Over time, in reports

**Goal:** A report says "this year so far" and "against last year" beside its other measures.

**Tasks**

- A measure of a report takes `running: true` and `before: year` (`{measure, label, running, before}`) when a group is a date by month or quarter, with the same meaning as on pages (D-296).
- In the table, a cross table, the chart of the report, Excel, CSV and emails; totals say only what adds up.
- The studio sets them; `render --text` prints them.

**Done when:** a report shows amount, amount of the year so far and of the year before per month, and its numbers match those of a chart on a page.

**Out of scope:** a language for formulas over measures; forecasts.
