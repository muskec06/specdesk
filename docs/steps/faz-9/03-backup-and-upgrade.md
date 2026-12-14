# Phase 9 / 03 — Backup, restore and upgrades

**Goal:** Operators can back up an app and upgrade specdesk without losing data.

**Tasks**
- `specdesk admin backup|restore <dir>`: database (pg_dump/pg_restore when present, else a JSON dump of the app and platform tables) plus the files store, as one archive.
- Platform schema version in `sd_core.meta`; startup refuses a database from a newer specdesk with a short located message.
- Upgrade test: a database made by the previous release migrates to the current one (fixture dump in the repo).

**Done when:** backup → restore round trip test green on PGlite; push.

**Out of scope:** Point-in-time recovery, cloud backups.
