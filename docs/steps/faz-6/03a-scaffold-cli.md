# Phase 6 / 03a — scaffold: app and object

**Goal:** Agents and people start from correct files instead of writing boilerplate.

**Tasks**
- `specdesk scaffold app <dir> [--roles a,b]`: app.yaml, views/_app.yaml (menu), one sample object, package.json (type module, for hooks); passes `check` and `db apply` as is; refuses a non-empty dir.
- `specdesk scaffold object <dir> <name> --fields "code:text!,qty:decimal,supplier:link>supplier,status:select=draft|done"` (compact field syntax: `!` required, `>` link target, `=` select options): objects/<name>.yaml (all roles get full access), views/<name>.yaml (list columns), menu entry added (comments kept); refuses existing files; bad field specs are `SC001` lines with a hint.
- Generated files are minimal (labels come from names), so an agent reads few tokens.

**Done when:** Golden tests for generated files; generated app passes check, apply and a render; push.

**Out of scope:** hook/workflow scaffolds and MCP tools (03b).
