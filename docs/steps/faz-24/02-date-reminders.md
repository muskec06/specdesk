# Phase 24 / 02 — Reminders from dates

**Goal:** Nobody has to watch a list for contracts that end or invoices that are due.

**Tasks**

- Spec: an object says whom to tell so many days before or after one of its dates, and on which records (a filter); the recipients and texts are those of `notify` on transitions.
- One daily job per tenant in the app's time zone; once per record, rule and date; a changed date counts anew; a day the server was down is caught up.
- Only people who may read the record are told. Replaced (D-250) and deleted records are left out.
- `check` codes, studio field, text form, docs, schema line, an example.

**Done when:** a test moves the clock over the days before and after a date, a restart and a changed date.

**Out of scope:** reminders within a day; SMS and push.
