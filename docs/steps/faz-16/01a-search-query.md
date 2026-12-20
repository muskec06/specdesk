# Phase 16 / 01a — Search within an object: spec, query, API

**Goal:** A person or an agent finds records by typing words, not by building filters.

**Tasks**
- Spec: optional `search: [fields]` per object (text, longtext, select, record_name);
  default record name, title field and text fields. The checker refuses unknown or
  non-text fields with a hint (SD046).
- Query language: `q=<words>` on list, export and aggregate; every word in one search
  field; best title matches first when no sort is given. Same rule in PGlite and
  PostgreSQL (D-186).
- OpenAPI `q` parameter; MCP `data` list accepts it through `query`; docs.

**Done when:** tests for matching, ranking, aggregates, spec checks, the API and MCP pass.

**Out of scope:** UI (01b); search across objects (02); a search index (16/05 measures).
