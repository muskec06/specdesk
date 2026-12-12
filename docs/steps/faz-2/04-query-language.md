# Phase 2 / 04 — Filter, sort and paging language

**Goal:** One small query language shared by the API, CLI and agents (D-031).

**Tasks**
- Query string form: `field=value` (eq), `field[op]=value` with ops `ne gt gte lt lte in like null`; `sort=-order_date,record_name`; `limit`, `offset`.
- `parseQuery(object, params): ListQuery | QueryIssue[]` with `QLxxx` codes and hints; values typed by field type.
- Record service `list` supports the ops and multi-field sort; `in` uses `= ANY`.
- Text form for docs and `specdesk schema` (one line).

**Done when:** Parser table tests and service tests green; push.

**Out of scope:** OR groups, full-text search, cursor paging.
