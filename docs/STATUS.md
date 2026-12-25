# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05a-send-to-outside
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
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
| [03a-app-from-a-sheet](steps/faz-25/03a-app-from-a-sheet.md) | done | a7d6d05 |
| [03b-from-a-sheet-in-the-studio](steps/faz-25/03b-from-a-sheet-in-the-studio.md) | done | a7d6d05 |
| [04-own-organisation](steps/faz-25/04-own-organisation.md) | done | 38fdcfa |
| [05a-send-to-outside](steps/faz-25/05a-send-to-outside.md) | pending | |
| [05b-propose-a-message](steps/faz-25/05b-propose-a-message.md) | pending | |
| [06-phase-25-close](steps/faz-25/06-phase-25-close.md) | pending | |

## Latest handoff notes

### faz-25/04 — done (38fdcfa)

- There: `core/platform/organisation.ts` (`createOrganisations`: get, save, setLogo, logo; `pictureOf` judges a picture by its bytes), `server/organisation.ts` (`/_organisation`, `/_organisation/logo`), `/admin/organisation` (`ui/app/organisation.tsx`); `loadPrintView` puts it on prints, `pdf.ts` on PDFs, `drainOutbox` under emails. Platform schema 23.
- For the next step: `{company.<key>}` in texts (`spec/company-text.ts`), `source.organisation()`, email attachments with `cid`.
- Run: `npx vitest run packages/ui/src/node/organisation.test.ts packages/ui/src/app/organisation.test.tsx`
- Decision: D-263 (data of the tenant, replaces `company` of app.yaml as a whole, PNG or JPEG only).
- Open: prints carry the details of today, also for old records; the name of a tenant with SSO is changed here too.

### faz-25/03b — done (a7d6d05)

- There: `/_studio/propose` and `/_studio/objects` (all or nothing), `ui/app/from-sheet.tsx`, `ui/model/sheet-objects.ts` (`draftObjects`, `sheetSpecs`): files → proposal to correct → spec files → rows imported. The tutorial test now also writes the `csv` blocks of docs/site/first-app.md.
- For the next step: `readImport` (ui/app/read-import.ts) reads files for the import window and the studio.
- Run: `npx vitest run packages/cli/src/studio.test.ts packages/ui/src/e2e/studio.test.tsx`
- Decision: rows come in only after the person applied the migration; a workbook gives one object per sheet.
- Open: workbooks with several sheets cannot be scaffolded through MCP under one object name.

### faz-25/03a — done (a7d6d05)

- There: `core/data/propose.ts` (`proposeObjects(tables, known)`: types, options, required, unique, links), `core/data/cells.ts` (reading numbers and days, shared with the import), `cli/scaffold-sheet.ts` (`scaffold app|object --from`, `--dry-run`); MCP `scaffold` with `from`, `data import --sheet`; eval task `app-from-sheets`.
- For the next step: `proposeObjects`, `writeObjects` (undo when something fails).
- Run: `npx vitest run packages/core/src/data/propose.test.ts packages/cli/src/scaffold-sheet.test.ts`
- Decision: D-262 (fixed rules in core, doubtful columns stay text, agents name only files in the app's folder).
- Open: a second column with the same header is left out and its rows cannot be imported until it is renamed; the CLI and MCP take no chosen columns; not tried with a file made by real Excel.

## Tried and dropped
- (none)
