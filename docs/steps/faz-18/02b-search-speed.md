# Phase 18 / 02b — Search speed

**Goal:** Search has room below its target (200 ms, 100,000 records) on a slow runner too.

**Tasks**
- The nightly benchmark failed once at 201 ms with the same code that gave 164 ms; an A/B on one
  machine (18/01) showed no slower code. Make the search faster rather than raise the target.
- D-191 names pg_trgm: an index on the search fields where the extension can be made, the present
  query elsewhere. PGlite, `db plan` and `db apply` agree; a database user who may not create
  extensions still gets a working app and a hint.
- Compare before and after on one PostgreSQL with the same data, requests alternating.
- Lists that search with few letters (one or two) must not get slower.

**Done when:** every search case of scripts/bench.mjs is below 120 ms p95 on the nightly runner, or
the note says what stops it; same hits as before in tests; CHANGELOG.

**Out of scope:** ranking changes, search in comments and files.
