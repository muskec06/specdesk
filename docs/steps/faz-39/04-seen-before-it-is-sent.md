# Phase 39 / 04 — Seen before it is sent

**Goal:** what an app sends, and when, can be tried without a mail server and without waiting for a day.

**Tasks**

- `SMTP_URL=file:<folder>` writes each email as a file; `admin outbox --show <id>` prints one.
- `jobs list` names the reminders, dated emails and watches; `jobs run reminders --at 2026-10-05T07:00` runs them as if it were then, on
  a dry run by default: who would hear what, in their language.
- `data transition --at` for a database that is not a server's: hooks and rules that look at the day can be tried on another.
- `admin invite <email> --roles ... --lang tr`: what the People screen does, at the database.
- Times in emails of the platform in the time zone of the app, not UTC.

**Done when:** the acceptance run's reminder for tomorrow and its Saturday surcharge are tried by commands alone.

**Out of scope:** a mail server for tests; turning back the clock of a running server.
