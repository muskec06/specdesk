# Phase 2 / 06 — OpenAPI from the spec

**Goal:** A precise API description generated from the spec, for clients and agents.

**Tasks**
- `toOpenApi(model)`: OpenAPI 3.1 document; one schema per object (input and output), child rows, enums for selects, formats, query parameters from the query language, error schema.
- Served at `GET /api/v1/openapi.json`; deterministic output; golden test for examples/purchasing.
- `specdesk openapi <dir>` prints it.

**Done when:** Golden test green and the document parses as valid OpenAPI (structural check); push.

**Out of scope:** Client SDK generation.
