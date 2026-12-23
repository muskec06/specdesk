# Phase 21 / 02a — Bring back what was deleted: data and API

**Goal:** A record deleted by mistake can be restored over the API by who may delete it.

**Tasks**

- A "deleted" list per object for roles that may delete, with who and when; restore with its files.
- Restore checks unique values, link targets and permissions again and writes to the history; names a clash instead of failing.
- A setting for how many days deleted records stay (default: for ever, as now) and a job that removes them with their files after that.
- API, API document; MCP stays read-only (D-176).

**Done when:** API tests on PGlite and PostgreSQL, with two tenants and row rules; the purge is tested with a moved clock.

**Out of scope:** screens (02b); restoring a dropped column or object; undo for edits.
