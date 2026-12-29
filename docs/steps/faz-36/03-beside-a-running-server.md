# Phase 36 / 03 — Beside a running server

**Goal:** What the command line does on a database, it does at a server too, and live values can be sent and seen from it.

**Tasks**

- `data export --server` (`json`, `csv`, `xlsx`), and `specdesk signal send <server> <signal> [<record>] <value>` with a key in `SPECDESK_TOKEN`; a record by its number or title.
- The text of a record page shows its live values.
- A text of the organisation, people and integrations screens at a server, for an admin's key where the API gives it.

**Done when:** the acceptance run of this phase sends a value and reads it on the page of its record without a script of its own.

**Out of scope:** a command for everything of the API.
