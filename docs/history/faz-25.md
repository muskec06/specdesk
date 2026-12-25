# faz-25: handoff notes

### faz-25/02a — done (c0a17fa)

- What exists: core data/import.ts (`separator`, `closeField`, `commaNumbers`; options `columns` and `values`; result `suggested`, `left`, `unmatched`), `_import` also takes JSON `{ csv, columns, values }`, app/import-dialog.tsx (choices, kept in localStorage per person and object).
- For the next step: `importRows` runs in one transaction; 02b records there which records it made or changed.
- Run: `npx vitest run packages/core/src/data/import.test.ts packages/ui/src/app/import-dialog.test.tsx`
- Decision: D-259. An amount like `1.250` is refused as unclear; it was read as 1.25.
- Open: `_import` is not in the OpenAPI description; the command line and MCP take no chosen columns yet. Excel files (25/01) wait for the user's permission for a library used by the tests.

### faz-25/02b — done (e3fe0f7)

- What exists: core data/imports.ts (`startImport`, `finishImport`, `createImports` with `list` and `undo`), table `sd_core.imports`, `audit.import_id` (schema 21), `Ctx.import`; routes `/<object>/_imports` and `…/_undo`; app/import-list.tsx in the import window; the activity names the file.
- For the next step: `importRows` takes `file`, the name in the list; Excel files go through the same function.
- Run: `npx vitest run packages/core/src/data/import.test.ts packages/server/src/export.test.ts`
- Decision: D-260. DA021 is taken; Excel uses DA022.
- Open: records of other objects that a hook made during the import stay; hooks run again when it is taken back.

### faz-25/01a — done (925915e)

- What exists: core/src/xlsx (`readXlsx`, `xlsxBuffer`, zip with limits), `exportXlsx`, `importFile` (text or Buffer); `?format=xlsx`, `_import` with an .xlsx body or `{ xlsx: base64 }`; list menu "Export", the import window takes both kinds; `data export --format xlsx --out`.
- For the next step: `readXlsx` gives rows as `CsvRow` with `numbers`; one sheet of plain values.
- Run: `npx vitest run packages/core/src/xlsx packages/core/src/data/import.test.ts packages/server/src/export.test.ts`
- Decision: D-261 (own code, `@e965/xlsx` in tests only); IM008 and DA022.
- Open: not tried in real Excel; list export and `_import` are not in the OpenAPI description.

### faz-25/01b — done (290910c)

- What exists: ui/src/text/report-sheet.ts (`reportSheet`), `GET /_reports/<object>/<view>?format=xlsx`, cli report-mails.ts (`reportFile`), `report_mails.attach` and the file in the outbox (schema 22), "Export" on the report page and the check box in its email dialog.
- For the next step: messages of the outbox can carry a file (`file`, `file_name`; `MailMessage.attachments`), 05 needs that for the PDF.
- Run: `npx vitest run packages/cli/src/report-mails.test.ts packages/ui/src/app/report.test.tsx`
- Open: charts are not in the file, only the numbers.
