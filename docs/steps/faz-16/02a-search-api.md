# Phase 16 / 02a — Search across the app: API, text render, MCP

**Goal:** One request finds any record the person may read.

**Tasks**
- Core `searchApp`: `q=` on every readable object with search fields (row rules and key
  limits apply), a few hits per object `{id, title, record_name, match}`, objects ordered
  by their best hit.
- API `GET /_search?q=&limit=`; OpenAPI; docs.
- Data source `search` (HTTP, node, fake); `specdesk render --text /_search?q=...`.
- MCP `data` list with `object: *`, within the tools-list budget.

**Done when:** tests for permissions, ordering, limits, the render and MCP pass.

**Out of scope:** the command palette (02b); search in comments and files.
