# Phase 6 / 02a — MCP server: spec and hook writes

**Goal:** An agent changes spec and hook files through MCP and gets the check result back in the same call.

**Tasks**
- `spec_write` (path + full YAML) and `spec_patch` (path + list of `{at: "fields.qty.min", set|remove}`): only app.yaml, objects/*.yaml, views/*.yaml inside the app dir; comments kept (yaml Document API); runs `check` and returns its text; a failing check still writes (the agent fixes next) unless `dry_run` (checks the proposed text without writing).
- `hook_write` for hooks/*.ts: syntax errors with line (TypeScript parser), non-erasable syntax refused (Node strips types), then the `check` text (HK001 sees the new exports).
- Path escape, wrong file kind and bad patch paths are tool errors with a hint.

**Done when:** MCP client tests: write, patch with comments kept, dry run, hook syntax error, path escape; push.

**Out of scope:** Database and data tools (02b), undo history.
