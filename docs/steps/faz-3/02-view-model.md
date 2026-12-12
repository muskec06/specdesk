# Phase 3 / 02 — Data source, API client and view model

**Goal:** Screens are computed as plain data before any React code draws them (D-042).

**Tasks**
- `DataSource` interface (list, get, insert, update, remove, history, me) with two adapters: HTTP client over the REST API (fetch, error body → typed errors) and a record-service adapter (tests, CLI).
- View model builders: `listView(model, object, query, result, lang)` and `formView(model, object, doc, errors, lang)`; default columns and form layout from the spec (D-043).
- Value formatting: money with app currency, decimals, dates (locale), bool, select labels, link titles (title_field / record_name), user names.
- Unit tests for builders and formatting (TR and EN).

**Done when:** Builders cover every field type; tests green; push.

**Out of scope:** React screens, text output.
