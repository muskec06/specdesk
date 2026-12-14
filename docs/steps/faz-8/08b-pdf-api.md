# Phase 8 / 08b — PDF over the API and from hooks

**Goal:** Users, agents and hooks get a record's PDF from the server.

**Tasks**
- API `GET /api/v1/<object>/<id>/pdf[/<view>]` (read permission of the record; `?lang=`, `?paper=`); the renderer is injected by `serve`, so the server package stays free of the UI.
- "Download PDF" on the print page; OpenAPI entry; MCP tool if cheap.
- Hook helper to render a record's PDF and store it in an `attachment` field.
- Tests: `%PDF` response, permission refused (403/404), unknown view 404, hook attaches the file.

**Done when:** tests green; push.

**Out of scope:** Digital signatures, email sending.
