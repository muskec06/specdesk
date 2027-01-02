# Phase 47 / 02f — No parameter in vain

**Goal:** a call whose parameter is misspelt says so and does nothing, rather than doing something else.

**Tasks**

- Every route under `/api/v1` refuses a query parameter it does not know (`400`, its name, the ones there are, the nearest as a hint). Lists and figures do so already by their fields.
- Yes or no is `true`, `false`, `1` or `0`; anything else is refused. Today `dry_run=1` at an import writes the records.
- What a route knows comes from the same place as the OpenAPI document; a test asks every route of it.
- Left alone: what an identity provider sends back to the sign-in, and the pages and files of the UI.
- The web app, the command line, the MCP server and the examples of the docs send nothing that is refused now.
- `docs/site/integrations.md`: a device that sends hourly figures, from the key to `upsert`, and that an import answers `200` with `ok: false` when a row is wrong.

**Done when:** `_import?key=serial` and `_import?dry_run=maybe` are refused with a hint and nothing is written.

**Out of scope:** unknown fields in a body (refused already); routes written by an app.
