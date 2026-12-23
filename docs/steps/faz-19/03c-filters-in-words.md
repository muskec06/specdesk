# Phase 19 / 03c — Filters in words

**Goal:** Nobody has to write query text to set a filter or a condition in the studio.

**Tasks**
- One editor for a condition: field, comparison and value, as the filter bar of the lists shows them
  (packages/ui/src/model/filters.ts); options, links, dates and `@me`/`@today` as choices.
- Use it for the filter of list, board, calendar and list with record, the filter of page blocks,
  link filters, form rules, transition `if` and permission `where`.
- The text stays available, and a text the editor cannot show is kept and shown as text.

**Done when:** a test sets one condition of each place without typing query text, and every filter in
examples/ opens in the editor and is written back unchanged.

**Out of scope:** new comparisons in the filter language; measures of reports.
