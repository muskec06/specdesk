# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05-calendar-feed
**Report counter:** 5 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-24-faz-23-faz-sonu.md](reports/2026-12-24-faz-23-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23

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
| 24 | Deadlines and approvals | active |

## Phase 24 — Deadlines and approvals

| Step | Status | Commit |
| --- | --- | --- |
| [01-excel-files](steps/faz-24/01-excel-files.md) | open: adding the Excel library needs the user's permission | |
| [02-date-reminders](steps/faz-24/02-date-reminders.md) | done | ed2ffab |
| [03a-locked-states](steps/faz-24/03a-locked-states.md) | done | 774bbd6 |
| [03b-approvals](steps/faz-24/03b-approvals.md) | done | f3e9447 |
| [03c-stand-ins](steps/faz-24/03c-stand-ins.md) | done | 75b6a4a |
| [04-offline-drafts](steps/faz-24/04-offline-drafts.md) | done | daaf4e4 |
| [05-calendar-feed](steps/faz-24/05-calendar-feed.md) | pending | |
| [06-phase-24-close](steps/faz-24/06-phase-24-close.md) | pending | |

## Latest handoff notes

### faz-24/04 — done (daaf4e4)

- What exists: ui model/drafts.ts (`createDrafts`, `draftsView`; own IndexedDB store), app/drafts.tsx (`/_drafts`), `useDrafts` in offline.tsx, `?_draft=` of the new form; core `insert(..., { key })` with `madeBefore`, header `Idempotency-Key`, DA020.
- For the next step: nothing needed by 24/05.
- Run: `node scripts/ui-offline.mjs` (after build and build:app)
- Decision: D-256. Without a network only new records are written, never changes to records.
- Open: attachments cannot be added to a draft; a real phone is not tried.

### faz-24/03c — done (75b6a4a)

- What exists: core data/stand-ins.ts (`createStandIns`, `representedBy`, table `sd_core.stand_ins`, schema 19), `for` of `_transition` and `transitions()`, `ctx.behalf` → `behalf_of` in audit, approvals and timeline, `/_stand_in`, `myApprovals` (data/work.ts), app/away.tsx in My work.
- For the next step: nothing needed by 24/04.
- Run: `npx vitest run packages/core/src/data/stand-ins.test.ts`
- Decision: D-255. A stand-in runs transitions only; one person counts once, whoever acts for them.
- Open: My work looks at the 100 longest waiting records per object.

### faz-24/03b — done (f3e9447)

- What exists: `approvals` of a transition (spec/approvals.ts: `countApprovals`, `helps`; `approvalsNeeded`; WF011), core data/approvals.ts (`tally`, `giveApproval`, table `sd_core.approvals`, schema 18), `_approvals` in the answer, DV027, panel app/approvals.tsx, scripts/ui-approvals.mjs (nightly).
- For the next step: `tally(t, need, given, ctx)` decides who counts; `transitions()` gives blockers and counts for the form.
- Run: `node scripts/ui-approvals.mjs` (after build and build:app)
- Decision: D-254. An approval holds for one version of the record.
- Open: none.

## Tried and dropped
- (none)
