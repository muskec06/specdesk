# Phase 22 / 01a — Time zone of an app: server

**Goal:** Dates and hours are those of the people who use the app, not UTC.

**Tasks**

- `timezone` in app.yaml (an IANA name, default UTC), checked, in the studio's app settings as a list.
- `today()`, `date today` defaults, `$today`, record names, overdue reminders and report groups use it on the server.
- The hour of a report email and the cron of jobs are in it; a day with a clock change neither skips nor repeats a run.
- CSV exports and report emails show its hours and days; the API and the database stay UTC.

**Done when:** a test with the clock at 22:30 UTC and `Europe/Istanbul` gets tomorrow's date in a default, a filter, a report group and an email; without the key the golden files stay as they are.

**Out of scope:** a time zone per person or tenant; the screens (01b).
