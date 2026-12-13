# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-8/04
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 7 phase end](reports/2026-12-13-faz-7-faz-sonu.md)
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
| [04-import](steps/faz-8/04-import.md) | pending | |
| [05-report-spec](steps/faz-8/05-report-spec.md) | pending | |
| [06-report-ui](steps/faz-8/06-report-ui.md) | pending | |
| [07-print-format](steps/faz-8/07-print-format.md) | pending | |
| [08-pdf](steps/faz-8/08-pdf.md) | pending | |
| [09-app-i18n](steps/faz-8/09-app-i18n.md) | pending | |
| [10-phase-8-e2e](steps/faz-8/10-phase-8-e2e.md) | pending | |
| [11-faz-9-plani](steps/faz-8/11-faz-9-plani.md) | pending | |

## Latest handoff notes

### 03-export — done (c4e81d6)
- What's there: core data/export.ts (exportRows async generator, exportFields, EXPORT_FORMATS); server GET /<object>?format= (sendExport, streamed); cli data.ts (specdesk data export … --user); ui list "Export CSV" link (AppSource.exportUrl)
- Next step uses: exportFields(def) and the CSV shape (record_name + labelled columns, link titles) for the import round trip; `specdesk data` command for `data import`
- Run: npx vitest run --project node packages/server/src/export.test.ts packages/cli/src/data.test.ts
- Decision: D-105
- Open: XLSX not done (needs a library decision); export header record_name is not translated

### 02-attachment-ui — done (cb7e64c)
- What's there: ui app/file-field.tsx (FileField, FileThumb, filesOf); form.tsx renders FileField for attachments (fileSaved); list CellView and board cards show FileThumb; format.ts 'name (size)'; studio settings accept|max_size|multiple; AppSource.uploadFile/removeFile/fileUrl (http + fake)
- Next step uses: source.fileUrl for links; fake source keeps limits like the server (DA013)
- Run: npx vitest run --project ui packages/ui/src/app/file-field.test.tsx
- Decision: D-104 (immediate saves, status line instead of byte progress)
- Open: list default columns still skip attachments (add the column in a view to see thumbnails); smoke step 11-attachment

### 01-file-storage — done (9e4dd63)
- What's there: spec files.ts (parseSize, formatSize, validAccept, acceptsFile, isFileRef, DEFAULT_MAX_FILE_SIZE; FL001/FL002; field max_size in bytes); core files/ (FileStore, diskStore, memoryStore, createFileService: upload/download/remove/purge); server files.ts (fileRoutes); serve --files (fileStoreFor)
- Next step uses: POST /api/v1/<object>/<id>/files/<field>?name= (raw body, content-type) → {data: doc}; GET/DELETE …/files/<field>[/<fileId>]; value {id,name,size,type} or a list when multiple
- Run: npx vitest run --project node packages/server/src/files.test.ts
- Decision: D-103 (raw-body uploads, server-built keys, DV018)
- Open: purchasing item.image now has max_size 2MB; record delete purges files (soft delete has no restore)

## Tried and dropped
- (none)
