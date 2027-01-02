# Phase 48 / 04a — What was measured

**Goal:** a signal can keep its past without filling the disk.

**Tasks**

- A signal says what it keeps: raw values for days, hours and days for years. Without it nothing changes.
- Average, least, greatest and last of each span, for counters the difference, also over a reset; the day is that of the app's zone. A late value lands in its own hour.
- One table of the platform for all, in parts by time so that old ones go at once; PostgreSQL alone is enough, no extension. Measured: 200 signals every 5 seconds for a year, in size and in the time of a question.
- Tenants, rights of the signal, taking out and erasing, backup and the move to a newer schema as for the rest.

**Done when:** the load above is measured and written down, and a year of hours is read within 200 ms.

**Out of scope:** showing it (04b); thousands of values a second: that is work for a database of time series.
