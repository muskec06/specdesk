# Phase 30 / 05a — Over time, on pages

**Goal:** "This year so far" and "against last year" are lines in the spec of a page.

**Tasks**

- `running: true` (each month adds to the ones before, from the start of the year) and `before: year` (the same period a year before, with the change in percent) for line charts and tiles.
- The running year compares up to the same day; days in the time zone of the app, 29 February and unfinished periods are tested.
- They follow a period chosen for the page. The studio sets them; `render --text` prints both years.

**Done when:** a chart shows this year and the last as two lines, and the numbers match a count by hand.

**Out of scope:** reports (05b); a language for formulas over measures; forecasts; weeks and days in such a chart.
