# Phase 6 / 02 — MCP server: write tools

**Goal:** An agent changes an app through MCP and gets the check result back in the same call.

**Tasks**
- `spec_write` (path + full YAML) and `spec_patch` (path + list of `{at: "fields.qty.min", set|remove}`): writes only inside the app dir, keeps comments where the YAML library allows, runs `check` and returns its summary; a failing check still writes (the agent fixes next) unless `dry_run`.
- `hook_write` for hooks/*.ts with a type check of the file (tsc on that file only) in the result.
- `db_plan` / `db_apply` (migration plan text; apply only on the configured database, never a real PostgreSQL without `--allow-apply`).
- `data` tool: list/get/insert/update/transition through the record service as a named user (permissions apply).

**Done when:** MCP client test builds a small object end to end (write spec → check → apply → insert → render); path escape and permission tests; push.

**Out of scope:** Studio UI, undo history.
