# Phase 16 / 01 — Search within an object

**Goal:** A person or an agent finds records by typing words, not by building filters.

**Tasks**
- Spec: optional `search: [fields]` per object; default is the title field plus the
  short text fields. The checker refuses unknown or non-text fields with a hint.
- Data: a search vector per object (generated column, `simple` configuration, GIN index),
  kept in the migration plan like any other column; prefix matching on each word.
- Query language: `q=<words>` on list, export and aggregate; ranks when no sort is given.
  The same rule in PGlite and PostgreSQL.
- UI: a search box above the list (`/` focuses it), kept in the URL and in saved filters;
  text render shows `search: <words>`.
- MCP `data` list accepts `q`; OpenAPI and docs.

**Done when:** tests for matching, ranking, permissions (row rules still apply), migration
of an existing app, and the list box pass; docs.

**Out of scope:** search across objects (02); typo tolerance; languages other than `simple`.
