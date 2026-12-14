# Phase 8 / 04a — Import: core, API, CLI, MCP

**Goal:** Load records from CSV safely: check first, then write.

**Tasks**
- Core: `importRows(object, rows, {mode: insert|upsert, key})` maps columns by field name or label, converts types, resolves links by title or id and runs the normal validation and hooks.
- Dry run returns located errors (`file.csv:<row> <field> <code> message`); the real run is one transaction per import (all or nothing).
- API `POST /api/v1/<object>/_import?dry_run=true&upsert=<field>` with the CSV as the body (the UI uses it in 04b).
- CLI `specdesk data import <dir> <object> <file.csv> --user <email> [--upsert <field>] [--dry-run]`; MCP `data_import` with the same output (summary by default).
- Tests: type errors, unknown link, upsert by unique field, rollback on error, export → import round trip.

**Done when:** core, API, CLI and MCP tests green; push.

**Out of scope:** UI (04b), child table import, scheduled imports.
