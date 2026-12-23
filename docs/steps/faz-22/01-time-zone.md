# Phase 22 / 01 — Time zone of an app

**Goal:** Dates and hours are those of the people who use the app, not UTC.

**Tasks**

- `timezone` in app.yaml (an IANA name, default UTC), checked, in the studio's app settings as a picker.
- `today()`, `date today` defaults, overdue, period filters and report groups by day, week and month use it, in the server and in the browser.
- Screens, prints, exports and report emails show hours in it; the API and the database stay UTC.
- The hour of a report email and the cron of jobs are in it; a day with a clock change neither skips nor repeats a run.

**Done when:** a test with the clock at 22:30 UTC and `Europe/Istanbul` gets tomorrow's date in a default, a filter, a report group and an email; without the key the golden files stay as they are.

**Out of scope:** a time zone per person or tenant.
