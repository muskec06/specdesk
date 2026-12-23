# Phase 21 / 02 — Bring back what was deleted

**Goal:** A record deleted by mistake can be restored by the person or an admin.

**Tasks**

- "Undo" in the notice after deleting; a "Deleted" list per object for roles that may delete, with who and when.
- Restore checks unique fields, link targets and permissions again and writes to the history; names a clash instead of failing.
- A setting for how many days deleted records stay (default: for ever, as now) and a job that removes them with their files after that.
- API, API document, MCP stays read-only (D-176).

**Done when:** API tests on PGlite and PostgreSQL, with two tenants and row rules; a UI test for Undo; the purge is tested with a moved clock.

**Out of scope:** restoring a dropped column or object; undo for edits.
