# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-8/07a
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-14 Phase 8 interim 2](reports/2026-12-14-faz-8-ara-2.md)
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
| [06a-report-screen](steps/faz-8/06a-report-screen.md) | done | 552ac4e |
| [06b-report-studio](steps/faz-8/06b-report-studio.md) | done | ae80416 |
| [07a-print-spec](steps/faz-8/07a-print-spec.md) | pending | |
| [07b-print-page](steps/faz-8/07b-print-page.md) | pending | |
| [08-pdf](steps/faz-8/08-pdf.md) | pending | |
| [09-app-i18n](steps/faz-8/09-app-i18n.md) | pending | |
| [10-phase-8-e2e](steps/faz-8/10-phase-8-e2e.md) | pending | |
| [11-faz-9-plani](steps/faz-8/11-faz-9-plani.md) | pending | |

## Latest handoff notes

### 06b-report-studio — done (ae80416)
- Has: ui/model/view-editor.ts (reportSettings, reportOps, measureLabel, addReportViewOps, renderViews report); app/view-editor.tsx ReportForm + "Add report"; cli golden fixtures/studio/purchase-order-reports.yaml; ui-smoke step 12-report (drill down)
- Next step uses: the studio preview renders any route through renderCommand; report views as in D-108
- Run: pnpm vitest run --project ui packages/ui/src/app/view-editor.test.tsx
- Decision: D-110 (whole-list edits; label per language)
- Open: sort after the 200-group limit; subtotals only for the first level

### 06a-report-screen — done (552ac4e)
- Has: ui/app/report.tsx (ReportPage, ReportTable); model/report.ts (sections, chartModel, row href, groupFilter, reportCsv); views.ts TAB_TYPES + report; app.tsx route; fake-source report(); i18n report.*
- Next step uses: ReportPage for the studio preview; loadReportView(source, model, object, view, query, o); the server preview of a report is source.report
- Run: pnpm vitest run --project ui packages/ui/src/app/report.test.tsx
- Decision: D-109 (browser subtotals; avg subtotal blank; CSV of the shown result)
- Open: studio editing and ui-smoke screenshot (06b); subtotals only for the first level

### 05-report-spec — done (3920a2f)
- Has: spec ReportViewDef + checkReport (views.ts, VW008); core data/report.ts (runReport, reportQuery, reportFilter), records.aggregate `groups`/`limit`/`keys`; server GET /_reports/<object>/<view>; ui model/report.ts (loadReportView), renderReport, DataSource.report?; example purchase_order.spend
- Next step uses: `source.report(object, view, query) → ReportData`; `loadReportView(...) → ReportViewModel {columns, rows[{keys, cells, values}], totals, totalLabel, chart}`
- Run: pnpm specdesk render --text examples/purchasing /purchase_order/views/spend
- Decision: D-108 (route /_reports/<object>/<view>; runtime filter replaces the view filter on its field)
- Open: fake source has no report(); report views are not list tabs and the app has no report route yet (06); sort after the 200-group limit

## Tried and dropped
- (none)
