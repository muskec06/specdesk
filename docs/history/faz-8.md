# Phase 8 — history

Old handoff notes moved out of STATUS.md.

### 01-file-storage — done (9e4dd63)
- What's there: spec files.ts (parseSize, formatSize, validAccept, acceptsFile, isFileRef, DEFAULT_MAX_FILE_SIZE; FL001/FL002; field max_size in bytes); core files/ (FileStore, diskStore, memoryStore, createFileService: upload/download/remove/purge); server files.ts (fileRoutes); serve --files (fileStoreFor)
- Next step uses: POST /api/v1/<object>/<id>/files/<field>?name= (raw body, content-type) → {data: doc}; GET/DELETE …/files/<field>[/<fileId>]; value {id,name,size,type} or a list when multiple
- Run: npx vitest run --project node packages/server/src/files.test.ts
- Decision: D-103 (raw-body uploads, server-built keys, DV018)
- Open: purchasing item.image now has max_size 2MB; record delete purges files (soft delete has no restore)

### 02-attachment-ui — done (cb7e64c)
- What's there: ui app/file-field.tsx (FileField, FileThumb, filesOf); form.tsx renders FileField for attachments (fileSaved); list CellView and board cards show FileThumb; format.ts 'name (size)'; studio settings accept|max_size|multiple; AppSource.uploadFile/removeFile/fileUrl (http + fake)
- Next step uses: source.fileUrl for links; fake source keeps limits like the server (DA013)
- Run: npx vitest run --project ui packages/ui/src/app/file-field.test.tsx
- Decision: D-104 (immediate saves, status line instead of byte progress)
- Open: list default columns still skip attachments (add the column in a view to see thumbnails); smoke step 11-attachment

### 03-export — done (c4e81d6)
- What's there: core data/export.ts (exportRows async generator, exportFields, EXPORT_FORMATS); server GET /<object>?format= (sendExport, streamed); cli data.ts (specdesk data export … --user); ui list "Export CSV" link (AppSource.exportUrl)
- Next step uses: exportFields(def) and the CSV shape (record_name + labelled columns, link titles) for the import round trip; `specdesk data` command for `data import`
- Run: npx vitest run --project node packages/server/src/export.test.ts packages/cli/src/data.test.ts
- Decision: D-105
- Open: XLSX not done (needs a library decision); export header record_name is not translated

### 04a-import-core — done (fff409d)
- What's there: core data/import.ts (parseCsv, importRows, formatImport, IMPORT_MAX_ISSUES; IM001–IM007 in DATA_CODES); POST /api/v1/<object>/_import?dry_run=true&upsert=<field>&file= (text/csv body) → {data: ImportResult + text}; cli `data import`; MCP data op import (csv, upsert, dry_run)
- Next step uses: the API's ImportResult {ok, dryRun, rows, inserted, updated, columns[{header, field?, skipped?}], issues[{line, target, code, message}], text}
- Run: npx vitest run --project node packages/core/src/data/import.test.ts
- Decision: D-106; interim report docs/reports/2026-12-14-faz-8-ara.md
- Open: dry run runs hooks too; MCP tools/list budget now 4.7 KB

### 04b-import-ui — done (5dae491)
- Has: ui/app/import-dialog.tsx (ImportDialog, importKeys); list.tsx "Import CSV" button (create permission); AppSource.importCsv (http POST /<object>/_import, text/csv); fake-source fakeImport; i18n import.*
- Next step uses: `source.importCsv(object, csv, {dryRun, upsert?, file?}) → ImportResult` (ui/model/source.ts)
- Run: pnpm vitest run --project ui packages/ui/src/app/import-dialog.test.tsx
- Decision: D-107 (dry run on file choice; server mapping shown; Import only after a clean dry run)
- Open: no XLSX; dry run runs hooks (D-106); smoke has no import step

### 05-report-spec — done (3920a2f)
- Has: spec ReportViewDef + checkReport (views.ts, VW008); core data/report.ts (runReport, reportQuery, reportFilter), records.aggregate `groups`/`limit`/`keys`; server GET /_reports/<object>/<view>; ui model/report.ts (loadReportView), renderReport, DataSource.report?; example purchase_order.spend
- Next step uses: `source.report(object, view, query) → ReportData`; `loadReportView(...) → ReportViewModel {columns, rows[{keys, cells, values}], totals, totalLabel, chart}`
- Run: pnpm specdesk render --text examples/purchasing /purchase_order/views/spend
- Decision: D-108 (route /_reports/<object>/<view>; runtime filter replaces the view filter on its field)
- Open: fake source has no report(); report views are not list tabs and the app has no report route yet (06); sort after the 200-group limit

### 06a-report-screen — done (552ac4e)
- Has: ui/app/report.tsx (ReportPage, ReportTable); model/report.ts (sections, chartModel, row href, groupFilter, reportCsv); views.ts TAB_TYPES + report; app.tsx route; fake-source report(); i18n report.*
- Next step uses: ReportPage for the studio preview; loadReportView(source, model, object, view, query, o); the server preview of a report is source.report
- Run: pnpm vitest run --project ui packages/ui/src/app/report.test.tsx
- Decision: D-109 (browser subtotals; avg subtotal blank; CSV of the shown result)
- Open: studio editing and ui-smoke screenshot (06b); subtotals only for the first level

### 06b-report-studio — done (ae80416)
- Has: ui/model/view-editor.ts (reportSettings, reportOps, measureLabel, addReportViewOps, renderViews report); app/view-editor.tsx ReportForm + "Add report"; cli golden fixtures/studio/purchase-order-reports.yaml; ui-smoke step 12-report (drill down)
- Next step uses: the studio preview renders any route through renderCommand; report views as in D-108
- Run: pnpm vitest run --project ui packages/ui/src/app/view-editor.test.tsx
- Decision: D-110 (whole-list edits; label per language)
- Open: sort after the 200-group limit; subtotals only for the first level

### 07a-print-spec — done (856bebb)
- Has: spec PrintViewDef + checkPrint (views.ts; table columns checked via FieldInfo.columns), app.yaml company; ui model/print.ts (loadPrintView, defaultPrint, printViews); renderPrint; CLI render /<object>/<id|@n>/print[/<view>]; example purchase_order.order_print + assets/logo.svg
- Next step uses: `loadPrintView(source, model, object, id, view?, o) → PrintViewModel {company, title, recordName, header, sections, tables, totals, footer}`
- Run: pnpm specdesk render --text examples/purchasing /purchase_order/@1/print
- Decision: D-111 (default format; first print view is the default; logo under assets/)
- Open: logo file is not checked to exist nor served yet (07b)

### 07b-print-page — done (92bc621)
- Has: ui/app/print.tsx (PrintPage, PrintSheet, printCss), routes outside Shell in app.tsx, PrintAction in form.tsx; AppSource.assetUrl; server APP_ASSETS static route (assetsDir from `serve`).
- Next step uses: loadPrintView + printCss for PDF output; GET /_app-assets/<file> for the logo.
- Run: pnpm -s smoke:ui (step "print page", smoke-out/13-print.png)
- Decision: D-112 (print route without shell, browser printing, images-only assets route).
- Open: page numbers / running header need PDF (08); fake-source assetUrl ignores base.

### 08a-pdf-render — done (7964790)
- Has: ui/node/pdf.ts (printPdf(vm, {paper, logo, now}), readLogo(dir, path), pdfPageCount); CLI `specdesk print` and `render --pdf <file>` on print routes.
- Next step uses: printPdf + readLogo from @specdesk/ui/node, injected into the server by `serve` (server must not import ui).
- Run: pnpm specdesk print examples/purchasing purchase_order @1 --out /tmp/po.pdf --lang tr
- Decision: D-113 (pdfkit + DejaVu Sans + svg-to-pdfkit, no browser).
- Open: PDF has no running table title on continuation pages; fonts are DejaVu only.

### 08b-pdf-api — done (57b3318)
- Has: server route GET /<object>/<id>/pdf[/<view>] (ServerOptions.pdf), core PdfRenderer + HookContext.attachPdf, ui/node createPdfRenderer(model, dir), print page "Download PDF" (AppSource.pdfUrl), OpenAPI pdf_<object>.
- Next step uses: createPdfRenderer for any host; ctx.attachPdf in hooks.
- Run: npx vitest run --project ui packages/ui/src/node/pdf-api.test.ts
- Decision: D-114 (renderer injected by the host; attachPdf writes run no hooks).
- Open: job runner hooks have no attachPdf; no MCP PDF tool (binary output); insert returns the version before attachPdf's write.

### 09a-spec-i18n — done (0131a7f)
- Has: spec/src/i18n.ts (textEntries, checkTranslations → IN001), AppDef.languages, LoadResult.warnings; cli/src/i18n.ts (i18n export|import); check prints warnings, JSON has `warnings`.
- Next step uses: model.app.languages for the UI language list; LoadResult.warnings (IN001) for the studio check panel.
- Run: pnpm specdesk i18n export examples/purchasing --lang tr --missing
- Decision: D-115 (warnings do not block; CSV key file#path; one-line language maps).
- Open: humanized labels (no label written) are not checked; notification titles are English templates.

### 09b-ui-i18n — done (5e1fc3b)
- Has: platform userLang/setUserLang, PATCH /_auth/me {lang}, Me.lang, AppSource.setLang; i18n appLangs/LANG_NAMES, AppState.langs; object-editor labelText/labelOps (labelMissing, labelFallback), studio check warnings list (StudioCheck.warnings).
- Next step uses: the phase-8 e2e can switch language through the shell button (saved on the user).
- Run: npx vitest run --project ui packages/ui/src/app/app.test.tsx
- Decision: D-116.
- Open: view/page/menu editors do not show missing-language markers yet; formats already follow the language (Intl via LOCALES).

### 10-phase-8-e2e — done (40a127e)
- Has: ui-smoke step "imported a CSV" (smoke-out/14-import.png); evals tasks add-report, import-rows (+ replays); llms.txt "Files, reports, print, import".
- Next step uses: docs/PROJECT.md phase 9 definition for the phase-9 plan.
- Run: pnpm -s smoke:ui ; npx vitest run --project node packages/evals/src/harness.test.ts
- Decision: D-117. Nightly dispatched on 40a127e: green.
- Open: llms.txt is at 3.9 KB of its 4 KB budget.

## Phase 8 table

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
| [07a-print-spec](steps/faz-8/07a-print-spec.md) | done | 856bebb |
| [07b-print-page](steps/faz-8/07b-print-page.md) | done | 92bc621 |
| [08a-pdf-render](steps/faz-8/08a-pdf-render.md) | done | 7964790 |
| [08b-pdf-api](steps/faz-8/08b-pdf-api.md) | done | 57b3318 |
| [09a-spec-i18n](steps/faz-8/09a-spec-i18n.md) | done | 0131a7f |
| [09b-ui-i18n](steps/faz-8/09b-ui-i18n.md) | done | 5e1fc3b |
| [10-phase-8-e2e](steps/faz-8/10-phase-8-e2e.md) | done | 40a127e |
| [11-faz-9-plani](steps/faz-8/11-faz-9-plani.md) | done | c4738a9 |

### 09b-ui-i18n — done (5e1fc3b)
- Has: platform userLang/setUserLang, PATCH /_auth/me {lang}, Me.lang, AppSource.setLang; i18n appLangs/LANG_NAMES, AppState.langs; object-editor labelText/labelOps (labelMissing, labelFallback), studio check warnings list (StudioCheck.warnings).
- Next step uses: the phase-8 e2e can switch language through the shell button (saved on the user).
- Run: npx vitest run --project ui packages/ui/src/app/app.test.tsx
- Decision: D-116.
- Open: view/page/menu editors do not show missing-language markers yet; formats already follow the language (Intl via LOCALES).

### 10-phase-8-e2e — done (40a127e)
- Has: ui-smoke step "imported a CSV" (smoke-out/14-import.png); evals tasks add-report, import-rows (+ replays); llms.txt "Files, reports, print, import".
- Next step uses: docs/PROJECT.md phase 9 definition for the phase-9 plan.
- Run: pnpm -s smoke:ui ; npx vitest run --project node packages/evals/src/harness.test.ts
- Decision: D-117. Nightly dispatched on 40a127e: green.
- Open: llms.txt is at 3.9 KB of its 4 KB budget.

### 11-faz-9-plani — done (c4738a9)
- Has: docs/steps/faz-9/01..09 (Docker, production settings, backup, docs site + reference, demo, app packages + CLI, performance, e2e, release and hosting questions); Phase 8 table and notes in docs/history/faz-8.md; report docs/reports/2026-12-14-faz-8-faz-sonu.md
- Next step uses: `specdesk serve` (cli/src/serve.ts) and the built UI (packages/ui/dist-app) for the image
- Run: python3 scripts/progress.py
- Open: outside services and the license are asked in 9/09; nothing is published before
