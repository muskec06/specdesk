# Phase 16 / 02 — Search across the app

**Goal:** One box finds any record the person may read.

**Tasks**
- API `GET /_search?q=&limit=`: searches every readable object with a search vector,
  returns `{object, id, title, snippet, rank}` grouped by object; row rules apply.
- Command palette (Ctrl/Cmd+K) shows records under the commands, opens them with Enter;
  recent records first when the box is empty.
- Text render `specdesk render --text /_search?q=...`.
- MCP: `find` (or a `data` op) for agents, within the tools-list budget.

**Done when:** tests for permissions, grouping, palette keys and the render pass; docs.

**Out of scope:** search in comments and files (later); saved searches.
