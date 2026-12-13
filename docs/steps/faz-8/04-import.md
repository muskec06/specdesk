# Phase 8 / 04 — Import

**Goal:** Load records from CSV safely: check first, then write.

**Tasks**
- Core: `importRows(object, rows, {mode: insert|upsert, key})` maps columns by field name or label, converts types, resolves links by title or id and runs the normal validation and hooks.
- Dry run returns located errors (`file.csv:<row> <field> <code> message`); the real run is one transaction per import (all or nothing).
- CLI `specdesk data import <dir> <object> <file.csv> [--upsert <field>] [--dry-run]`; MCP `data_import` with the same output (summary by default).
- UI: import dialog on the list (upload, column mapping preview, dry run result, then import).
- Tests: type errors, unknown link, upsert by unique field, rollback on error, export → import round trip.

**Done when:** core, CLI, MCP and UI tests green; push.

**Out of scope:** Child table import, scheduled imports.
