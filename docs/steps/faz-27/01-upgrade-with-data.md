# Phase 27 / 01 — Upgrading with data

**Goal:** An organisation on 0.1.0 or 0.2.0 gets to this version without losing anything.

**Tasks**

- A database of 0.2.0 with data in every table is upgraded to platform schema 29 or later on real PostgreSQL and on PGlite; the numbers and names of records, the history and the files are compared before and after.
- A backup and an organisation's file made by the older version are restored in the new one.
- Restoring reads the backup in parts instead of all at once.
- The way back when an upgrade goes wrong is tried and written down.

**Done when:** a check in CI fails when an upgrade loses or changes something, and a large backup is restored with little memory.

**Out of scope:** changing the version without a stop of the server.
