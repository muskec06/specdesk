# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-8/06a
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-14 Phase 8 interim](reports/2026-12-14-faz-8-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | active |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 8 — Reports, print, files, i18n

| Step | Status | Commit |
| --- | --- | --- |
| [01-file-storage](steps/faz-8/01-file-storage.md) | done | 9e4dd63 |
| [02-attachment-ui](steps/faz-8/02-attachment-ui.md) | done | cb7e64c |
| [03-export](steps/faz-8/03-export.md) | done | c4e81d6 |
| [04a-import-core](steps/faz-8/04a-import-core.md) | done | fff409d |
| [04b-import-ui](steps/faz-8/04b-import-ui.md) | done | 5dae491 |
| [05-report-spec](steps/faz-8/05-report-spec.md) | done | 3920a2f |
| [06a-report-screen](steps/faz-8/06a-report-screen.md) | pending | |
| [06b-report-studio](steps/faz-8/06b-report-studio.md) | pending | |
| [07-print-format](steps/faz-8/07-print-format.md) | pending | |
| [08-pdf](steps/faz-8/08-pdf.md) | pending | |
| [09-app-i18n](steps/faz-8/09-app-i18n.md) | pending | |
| [10-phase-8-e2e](steps/faz-8/10-phase-8-e2e.md) | pending | |
| [11-faz-9-plani](steps/faz-8/11-faz-9-plani.md) | pending | |

## Latest handoff notes

### 05-report-spec — done (3920a2f)
- Has: spec ReportViewDef + checkReport (views.ts, VW008); core data/report.ts (runReport, reportQuery, reportFilter), records.aggregate `groups`/`limit`/`keys`; server GET /_reports/<object>/<view>; ui model/report.ts (loadReportView), renderReport, DataSource.report?; example purchase_order.spend
- Next step uses: `source.report(object, view, query) → ReportData`; `loadReportView(...) → ReportViewModel {columns, rows[{keys, cells, values}], totals, totalLabel, chart}`
- Run: pnpm specdesk render --text examples/purchasing /purchase_order/views/spend
- Decision: D-108 (route /_reports/<object>/<view>; runtime filter replaces the view filter on its field)
- Open: fake source has no report(); report views are not list tabs and the app has no report route yet (06); sort after the 200-group limit

### 04b-import-ui — done (5dae491)
- Has: ui/app/import-dialog.tsx (ImportDialog, importKeys); list.tsx "Import CSV" button (create permission); AppSource.importCsv (http POST /<object>/_import, text/csv); fake-source fakeImport; i18n import.*
- Next step uses: `source.importCsv(object, csv, {dryRun, upsert?, file?}) → ImportResult` (ui/model/source.ts)
- Run: pnpm vitest run --project ui packages/ui/src/app/import-dialog.test.tsx
- Decision: D-107 (dry run on file choice; server mapping shown; Import only after a clean dry run)
- Open: no XLSX; dry run runs hooks (D-106); smoke has no import step

### 04a-import-core — done (fff409d)
- What's there: core data/import.ts (parseCsv, importRows, formatImport, IMPORT_MAX_ISSUES; IM001–IM007 in DATA_CODES); POST /api/v1/<object>/_import?dry_run=true&upsert=<field>&file= (text/csv body) → {data: ImportResult + text}; cli `data import`; MCP data op import (csv, upsert, dry_run)
- Next step uses: the API's ImportResult {ok, dryRun, rows, inserted, updated, columns[{header, field?, skipped?}], issues[{line, target, code, message}], text}
- Run: npx vitest run --project node packages/core/src/data/import.test.ts
- Decision: D-106; interim report docs/reports/2026-12-14-faz-8-ara.md
- Open: dry run runs hooks too; MCP tools/list budget now 4.7 KB

## Tried and dropped
- (none)
