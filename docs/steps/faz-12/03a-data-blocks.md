# Phase 12 / 03a — Data blocks: timeline, progress, compare

**Goal:** Pages can show more than numbers and lists.

**Tasks**
- `timeline: {object, date, fields, filter, limit}`: records ordered by a date field
  (newest first), grouped by day.
- `progress: {object, measure, filter, goal, goal_filter}`: a measure against a goal. The
  goal is a number or another measure of the same object. Status colors: success at 100%,
  accent from 50%, warning below.
- `compare: {object, measure, date, period, group, filter}`: the current period against
  the previous one, with delta and direction, optionally per group. The period comes from
  the block (default month), because pages have no date filter yet.
- Each block: spec checks (VW002/VW003 field refs, VW004 goal_filter without a measure
  goal), text render, UI component, studio settings, i18n.

**Done when:** each new block appears in an example page with a text golden and a UI test;
push.

**Out of scope:** A record's own history in a timeline (with `record` in 03b). Maps.
