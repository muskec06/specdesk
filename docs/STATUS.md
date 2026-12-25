# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-phase-25-close
**Report counter:** 5 completed steps (interim report at 4; phase report at phase end)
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
| [05a-send-to-outside](steps/faz-25/05a-send-to-outside.md) | done | b381df5 |
| [05b-propose-a-message](steps/faz-25/05b-propose-a-message.md) | done | b381df5 |
| [06-phase-25-close](steps/faz-25/06-phase-25-close.md) | pending | |

## Latest handoff notes

### faz-25/05b — done (b381df5)

- There: proposal `operation: send` (core data/proposals.ts), approved alone and only with a signed-in session; MCP `data` with `op: send`; studio fields (`printSendOps`, "Then send" of a transition).
- For the next step: PLANNED in studio-coverage.test.ts is empty again; `specdesk schema` budgets are tight.
- Run: `npx vitest run packages/cli/src/send.test.ts packages/ui/src/app/{proposals,studio-coverage}.test.*`
- Decision: the approver sends as themselves, with their rights and daily limit.
- Open: a proposal says nothing about an address that changed since it was made; the person reads it.

### faz-25/05a — done (b381df5)

- There: `send: {to, subject, text}` on print views and `send: <print>` on transitions (WF012), `core/notify/sendings.ts` (`createSendings().send`, `checkMessage`; table `sd_core.sendings`, schema 24), `POST /<object>/<id>/_send`, `ui/app/send.tsx` (`SendDialog`), timeline entry `sent`, `render --text …/send`.
- For the next step: `services.sendings`, `proposedMessage`, `sendViews` (ui/model/send.ts).
- Run: `npx vitest run packages/cli/src/send.test.ts packages/ui/src/app/send.test.tsx`
- Decision: D-264 (a signed-in person who read it; 5 addresses, 50 messages a day; API keys cannot).
- Open: a transition with `send` runs before the window: closing it leaves the state changed; not tried with a real mail provider.

### faz-25/04 — done (38fdcfa)

- There: `core/platform/organisation.ts` (`createOrganisations`: get, save, setLogo, logo; `pictureOf` judges a picture by its bytes), `server/organisation.ts` (`/_organisation`, `/_organisation/logo`), `/admin/organisation` (`ui/app/organisation.tsx`); `loadPrintView` puts it on prints, `pdf.ts` on PDFs, `drainOutbox` under emails. Platform schema 23.
- For the next step: `{company.<key>}` in texts (`spec/company-text.ts`), `source.organisation()`, email attachments with `cid`.
- Run: `npx vitest run packages/ui/src/node/organisation.test.ts packages/ui/src/app/organisation.test.tsx`
- Decision: D-263 (data of the tenant, replaces `company` of app.yaml as a whole, PNG or JPEG only).
- Open: prints carry the details of today, also for old records; the name of a tenant with SSO is changed here too.

## Tried and dropped
- (none)
