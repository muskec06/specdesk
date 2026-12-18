# Changelog

## Unreleased

### Upgrading
- `specdesk upgrade <dir> --check` reports the platform schema, pending app migrations and
  destructive changes before an upgrade; see "Upgrading" in the deploy guide.

### Platform schema versions
Stored in `sd_core.meta` (`platform_schema`); a newer specdesk upgrades older databases.

| Version | Since | Change |
| --- | --- | --- |
| 1 | Phase 8 | platform tables before `sd_core.meta` |
| 2 | 0.1.0 (Phase 9) | `users.lang`, audit transitions, `sd_core.meta` |
| 3 | Phase 11 | outbox retries |
| 4 | Phase 11 | outbox responses |
| 5 | Phase 11 | integrations (inbound keys, webhooks) |
| 6 | Phase 11 | API key rate limits |
| 7 | Phase 13 | rate limits and login failures shared between processes |

## 0.1.0 — 2026-12-15

First release: the platform from spec to running app, built in Phases 0–9
(step history in docs/history/, decisions in docs/DECISIONS.md).

### Spec and checks
- YAML spec for apps, objects, fields, permissions, views, workflows and hooks; `specdesk
  check` reports `file:line CODE message` with a hint; `specdesk explain <code>`.
- Field types incl. links (with filters and fetch), child tables, select, money with an app
  currency, files; computed fields in a small expression language; naming series.
- App packages: a `specdesk.yaml` manifest, `use: [name@range]`, `extend:` files, package
  hooks; `specdesk package new|check`, `specdesk add`; a bundled `contacts` package.

### Data, API and logic
- PostgreSQL schema derived from the spec, migration plans with destructive-change guard;
  PGlite for tests and local use.
- Record service with validation, soft delete, audit log, row-level `own` access, multi-tenant
  records (tenant_id on every row); REST API with OpenAPI, sessions and API keys.
- Hooks in TypeScript bound by name; workflows with roles and notifications; scheduled jobs;
  in-app notifications (email is queued in an outbox; no sender yet); CSV/JSON import and
  export.

### User interface
- React UI derived from the spec: list, form, child tables, kanban, calendar, master-detail,
  dashboards (KPI, charts), custom pages, saved filters, bulk actions, command palette.
- Reports with groups, measures and totals; print layouts and PDF; attachments; TR + EN.
- Every screen renders as text (`specdesk render --text`) for tests and agents.
- Low-code studio (`serve --studio`): edits the same YAML files, shows the migration first.

### Agents
- `specdesk mcp`: the app as MCP tools (read, write, patch, scaffold, check, render, data,
  db, packages); `specdesk guide` / llms.txt under 4 KB.
- Eval suite of 12 tasks; with a real model 36/36 runs pass at a median 7.8k tokens per task.

### Operations
- Docker image and compose example; production config from environment; backup and restore
  with a schema version check; demo mode with scheduled reset; docs site with generated reference pages.
- Nightly checks: PostgreSQL tests, browser smoke test, container end-to-end, benchmark on
  100k orders (list p95 well under 200 ms, first paint well under 1.5 s).

### Known gaps
- Reports cannot aggregate child-table rows; link values are record ids in data tools (see
  examples/inventory/README.md).
- The studio does not edit `extend:` files; package assets are not served.
