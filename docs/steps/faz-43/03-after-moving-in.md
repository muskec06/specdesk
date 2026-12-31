# Phase 43 / 03 — After moving in

**Goal:** data that came yesterday is treated like data that was always there.

**Tasks**

- Emails and notices of days that passed before the data came: `db plan`, `jobs run --dry-run` and `admin emails` say how many are too old to be sent, and an admin can send them.
- `admin outbox` shows dated emails that wait, as `admin emails` counts them.
- Emails to people without an account go in the language a field of the record says, when the object names one.
- Saved lists, report emails and calendar addresses from the command line (`data saved`), read and made with the rights of `--user`.

**Done when:** a letting agency that loads its leases in the middle of a month misses no reminder it wants.

**Out of scope:** an email for every record of an import.
