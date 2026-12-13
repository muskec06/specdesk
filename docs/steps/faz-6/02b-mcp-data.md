# Phase 6 / 02b — MCP server: database and data tools

**Goal:** An agent applies its spec to a database and works with records through MCP.

**Tasks**
- `db_plan` / `db_apply` (migration plan text; apply only on the server's own PGlite database, or PostgreSQL only with `--allow-apply`).
- `data` tool: list/get/insert/update/transition through the record service as the configured user (permissions apply); results as short text (one line per record, errors `target code message`).
- MCP client test builds a small object end to end (write spec → check → apply → insert → render).

**Done when:** End-to-end MCP test and permission tests; push.

**Out of scope:** Studio UI, bulk import.
