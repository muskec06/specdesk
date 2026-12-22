# Phase 18 / 01 — Shares and durations in reports

**Goal:** A report shows "share resolved in time" and "average hours to resolve" without a hook
that stores them (gap 14 of examples/helpdesk).

**Tasks**
- Measure `share where <filter>`: percent of the group's rows that match; empty for no rows.
- Computed expression `hours_between(a, b)` for datetime and date fields (empty if one is empty).
- Spec check, database aggregate, UI, exports, text render and `schema views` text agree.
- examples/helpdesk: the report uses both; `resolved_in_time` and the hook code for them go.
- Search p95 rose from 83–99 to 125–164 ms between two nightly runs: compare the next one and look
  at the row rules if it stays.

**Done when:** PGlite and memory give the same numbers in tests; helpdesk needs no stored share.

**Out of scope:** business hours, medians, arithmetic between measures.
