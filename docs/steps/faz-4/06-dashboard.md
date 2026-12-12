# Phase 4 / 06 — Dashboards: KPIs and charts

**Goal:** An app page with numbers and charts over permitted data.

**Tasks**
- Aggregate API: `GET /api/v1/<object>/_aggregate?group=<field>&count&sum=<field>&<filters>` (permissions and own-rows applied; date grouping by day/week/month); OpenAPI.
- `dashboard` page: blocks `kpi` (count/sum/avg + filter + compare to previous period), `chart` (bar/line/donut by group), `list` (mini list view); grid layout.
- Charts as accessible SVG (no heavy chart dependency unless license-compatible and small); numbers formatted like fields.
- Text render: KPI lines and chart data as tables.

**Done when:** API tests (permissions, grouping, empty data); jsdom + golden for a purchasing dashboard; push.

**Out of scope:** Custom SQL, cross-object joins.
