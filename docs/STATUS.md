# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03a-app-from-a-sheet
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-25-ara.md](reports/2026-12-25-faz-25-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24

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
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | done |
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | active |

## Phase 25 — Moving in

| Step | Status | Commit |
| --- | --- | --- |
| [01a-excel-files](steps/faz-25/01a-excel-files.md) | done | 925915e |
| [01b-excel-reports](steps/faz-25/01b-excel-reports.md) | done | 290910c |
| [02a-chosen-columns](steps/faz-25/02a-chosen-columns.md) | done | c0a17fa |
| [02b-taking-an-import-back](steps/faz-25/02b-taking-an-import-back.md) | done | e3fe0f7 |
| [03a-app-from-a-sheet](steps/faz-25/03a-app-from-a-sheet.md) | pending | |
| [03b-from-a-sheet-in-the-studio](steps/faz-25/03b-from-a-sheet-in-the-studio.md) | pending | |
| [04-own-organisation](steps/faz-25/04-own-organisation.md) | pending | |
| [05-send-to-outside](steps/faz-25/05-send-to-outside.md) | pending | |
| [06-phase-25-close](steps/faz-25/06-phase-25-close.md) | pending | |

## Latest handoff notes

### faz-25/01b — done (290910c)

- What exists: ui/src/text/report-sheet.ts (`reportSheet`), `GET /_reports/<object>/<view>?format=xlsx`, cli report-mails.ts (`reportFile`), `report_mails.attach` and the file in the outbox (schema 22), "Export" on the report page and the check box in its email dialog.
- For the next step: messages of the outbox can carry a file (`file`, `file_name`; `MailMessage.attachments`), 05 needs that for the PDF.
- Run: `npx vitest run packages/cli/src/report-mails.test.ts packages/ui/src/app/report.test.tsx`
- Open: charts are not in the file, only the numbers.

### faz-25/01a — done (925915e)

- What exists: core/src/xlsx (`readXlsx`, `xlsxBuffer`, zip with limits), `exportXlsx`, `importFile` (text or Buffer); `?format=xlsx`, `_import` with an .xlsx body or `{ xlsx: base64 }`; list menu "Export", the import window takes both kinds; `data export --format xlsx --out`.
- For the next step: `readXlsx` gives rows as `CsvRow` with `numbers`; one sheet of plain values.
- Run: `npx vitest run packages/core/src/xlsx packages/core/src/data/import.test.ts packages/server/src/export.test.ts`
- Decision: D-261 (own code, `@e965/xlsx` in tests only); IM008 and DA022.
- Open: not tried in real Excel; list export and `_import` are not in the OpenAPI description.

### faz-25/02b — done (e3fe0f7)

- What exists: core data/imports.ts (`startImport`, `finishImport`, `createImports` with `list` and `undo`), table `sd_core.imports`, `audit.import_id` (schema 21), `Ctx.import`; routes `/<object>/_imports` and `…/_undo`; app/import-list.tsx in the import window; the activity names the file.
- For the next step: `importRows` takes `file`, the name in the list; Excel files go through the same function.
- Run: `npx vitest run packages/core/src/data/import.test.ts packages/server/src/export.test.ts`
- Decision: D-260. DA021 is taken; Excel uses DA022.
- Open: records of other objects that a hook made during the import stay; hooks run again when it is taken back.

## Tried and dropped
- (none)
