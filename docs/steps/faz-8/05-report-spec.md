# Phase 8 / 05 — Report spec and query

**Goal:** A report view groups and sums records, defined in the spec and computed in the database.

**Tasks**
- View type `report`: `object`, `filter`, `group_by` (fields, dates by day/week/month/quarter/year), `measures` (count, sum, avg, min, max of a field, with labels), `sort`, `totals`, optional `chart`.
- Checker codes for unknown fields, measures on non-numeric fields, too many groups.
- Core: SQL with GROUP BY under the same permission and tenant rules as lists; API `GET /api/v1/_reports/<view>` with runtime filter overrides.
- `render --text /<object>/views/<report>` prints the grouped table with totals.
- Example: a spend-by-supplier-by-month report in examples/purchasing.

**Done when:** core and API tests (grouping, permissions, totals) and the render golden green; push.

**Out of scope:** Report UI (06), pivot across two dimensions as columns.
