# Phase 6 / 01 — MCP server: read tools

**Goal:** An agent connected over MCP can learn an app without reading files: spec summary, check results and screens as text.

**Tasks**
- `specdesk mcp <dir>` starts an MCP server over stdio (`@modelcontextprotocol/sdk`, MIT).
- Tools (short summaries by default, `full: true` for detail): `schema` (same text as `specdesk schema [topic]`), `check` (`file:line code message` lines), `objects` (names, fields, views, workflow states), `render` (`render --text` for a route, sample or live database).
- Tool descriptions stay small: total `tools/list` payload under 3 KB (measure in a test).
- Errors are tool results with the usual one-line `code message` + hint, never stack traces.

**Done when:** In-process MCP client test lists tools and calls each against examples/purchasing; payload budget test; push.

**Out of scope:** Writing files or data (02), HTTP/SSE transport, auth.
