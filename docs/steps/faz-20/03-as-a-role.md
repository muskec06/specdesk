# Phase 20 / 03 — See it as a role

**Goal:** Someone who builds an app can check what each role sees and may do.

**Tasks**
- Studio: "view as <role>" for the preview of views, forms and pages.
- `data` over MCP takes `as: <role>` on a database without real data; never with `--agent` (D-176).
- Menu groups and pages may name the roles that see them; the check reports a page nobody sees.
- A new object in the studio asks who may read and who may change it, instead of all rights for all.

**Done when:** tests for each; `scripts/ui-studio.mjs` uses the new object question.

**Out of scope:** signing in as another person.
