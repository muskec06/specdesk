# Phase 9 / 04b — Generated reference

**Goal:** The reference cannot drift from the code.

**Tasks**
- Generate pages from the sources: spec keys (schema summary), view types, diagnostic codes (`explain`), CLI commands (usage), MCP tools, REST API (OpenAPI), hook context.
- A test fails when a generated page is stale (golden), like the other goldens.
- Search index (JSON) and `llms-full.txt` built from the same pages for agents.

**Done when:** reference pages build; staleness test green; push.

**Out of scope:** Translations of the docs (English only for now).
