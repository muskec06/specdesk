# Phase 6 / 03 — scaffold

**Goal:** Agents and people start from correct files instead of writing boilerplate.

**Tasks**
- `specdesk scaffold app <dir> --name <n>`: app.yaml, views/_app.yaml, one sample object, package.json for hooks; passes `check` and `db apply` as is.
- `specdesk scaffold object <name> --fields "code:text!,qty:decimal,supplier:link>supplier"` (compact field syntax, documented in `schema`), writes objects/<name>.yaml and views/<name>.yaml (list + form) and adds the nav entry.
- `scaffold hook <object> <event> <name>` and `scaffold workflow <object> --states a,b,c`.
- Same functions behind MCP tools (`scaffold_*`).

**Done when:** Golden tests for generated files; generated app passes check, apply and a render; push.

**Out of scope:** Interactive prompts, templates from the network.
