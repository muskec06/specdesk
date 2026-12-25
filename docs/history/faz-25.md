# Phase 25 — Moving in (history)

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01a-excel-files](../steps/faz-25/01a-excel-files.md) | done | 925915e |
| [01b-excel-reports](../steps/faz-25/01b-excel-reports.md) | done | 290910c |
| [02a-chosen-columns](../steps/faz-25/02a-chosen-columns.md) | done | c0a17fa |
| [02b-taking-an-import-back](../steps/faz-25/02b-taking-an-import-back.md) | done | e3fe0f7 |
| [03a-app-from-a-sheet](../steps/faz-25/03a-app-from-a-sheet.md) | done | a7d6d05 |
| [03b-from-a-sheet-in-the-studio](../steps/faz-25/03b-from-a-sheet-in-the-studio.md) | done | a7d6d05 |
| [04-own-organisation](../steps/faz-25/04-own-organisation.md) | done | 38fdcfa |
| [05a-send-to-outside](../steps/faz-25/05a-send-to-outside.md) | done | b381df5 |
| [05b-propose-a-message](../steps/faz-25/05b-propose-a-message.md) | done | b381df5 |
| [06-phase-25-close](../steps/faz-25/06-phase-25-close.md) | done | e7eabd7 |

## Handoff notes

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

### faz-25/03a — done (a7d6d05)

- There: `core/data/propose.ts` (`proposeObjects(tables, known)`: types, options, required, unique, links), `core/data/cells.ts` (reading numbers and days, shared with the import), `cli/scaffold-sheet.ts` (`scaffold app|object --from`, `--dry-run`); MCP `scaffold` with `from`, `data import --sheet`; eval task `app-from-sheets`.
- For the next step: `proposeObjects`, `writeObjects` (undo when something fails).
- Run: `npx vitest run packages/core/src/data/propose.test.ts packages/cli/src/scaffold-sheet.test.ts`
- Decision: D-262 (fixed rules in core, doubtful columns stay text, agents name only files in the app's folder).
- Open: a second column with the same header is left out and its rows cannot be imported until it is renamed; the CLI and MCP take no chosen columns; not tried with a file made by real Excel.

### faz-25/03b — done (a7d6d05)

- There: `/_studio/propose` and `/_studio/objects` (all or nothing), `ui/app/from-sheet.tsx`, `ui/model/sheet-objects.ts` (`draftObjects`, `sheetSpecs`): files → proposal to correct → spec files → rows imported. The tutorial test now also writes the `csv` blocks of docs/site/first-app.md.
- For the next step: `readImport` (ui/app/read-import.ts) reads files for the import window and the studio.
- Run: `npx vitest run packages/cli/src/studio.test.ts packages/ui/src/e2e/studio.test.tsx`
- Decision: rows come in only after the person applied the migration; a workbook gives one object per sheet.
- Open: workbooks with several sheets cannot be scaffolded through MCP under one object name.

### faz-25/04 — done (38fdcfa)

- There: `core/platform/organisation.ts` (`createOrganisations`: get, save, setLogo, logo; `pictureOf` judges a picture by its bytes), `server/organisation.ts` (`/_organisation`, `/_organisation/logo`), `/admin/organisation` (`ui/app/organisation.tsx`); `loadPrintView` puts it on prints, `pdf.ts` on PDFs, `drainOutbox` under emails. Platform schema 23.
- For the next step: `{company.<key>}` in texts (`spec/company-text.ts`), `source.organisation()`, email attachments with `cid`.
- Run: `npx vitest run packages/ui/src/node/organisation.test.ts packages/ui/src/app/organisation.test.tsx`
- Decision: D-263 (data of the tenant, replaces `company` of app.yaml as a whole, PNG or JPEG only).
- Open: prints carry the details of today, also for old records; the name of a tenant with SSO is changed here too.

### faz-25/05a — done (b381df5)

- There: `send: {to, subject, text}` on print views and `send: <print>` on transitions (WF012), `core/notify/sendings.ts` (`createSendings().send`, `checkMessage`; table `sd_core.sendings`, schema 24), `POST /<object>/<id>/_send`, `ui/app/send.tsx` (`SendDialog`), timeline entry `sent`, `render --text …/send`.
- For the next step: `services.sendings`, `proposedMessage`, `sendViews` (ui/model/send.ts).
- Run: `npx vitest run packages/cli/src/send.test.ts packages/ui/src/app/send.test.tsx`
- Decision: D-264 (a signed-in person who read it; 5 addresses, 50 messages a day; API keys cannot).
- Open: a transition with `send` runs before the window: closing it leaves the state changed; not tried with a real mail provider.

### faz-25/05b — done (b381df5)

- There: proposal `operation: send` (core data/proposals.ts), approved alone and only with a signed-in session; MCP `data` with `op: send`; studio fields (`printSendOps`, "Then send" of a transition).
- For the next step: PLANNED in studio-coverage.test.ts is empty again; `specdesk schema` budgets are tight.
- Run: `npx vitest run packages/cli/src/send.test.ts packages/ui/src/app/{proposals,studio-coverage}.test.*`
- Decision: the approver sends as themselves, with their rights and daily limit.
- Open: a proposal says nothing about an address that changed since it was made; the person reads it.

### faz-25/06 — done (e7eabd7)

- There: eval task `quote-by-email` and results after phase 25 (packages/evals/results/README.md), lines of `specdesk schema` for the organisation's details and `send`, hint of SD010 for `company.*`, steps of Phase 26; fixed: links to objects made from a sheet appeared before the app knew them.
- For the next step: sign-in is in core platform (users, sessions) and server/auth.ts; rate limits of the password sign-in are the model for codes.
- Run: `node packages/evals/dist/agent-cli.js prepare quote-by-email <dir>`
- Decision: D-265 (Phase 26, "Safe and private").
- Open: real Excel, a real mail provider, captcha, penetration test, a real phone, release (docs/RELEASE.md) → user.
