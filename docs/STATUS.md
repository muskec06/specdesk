# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03-reports-by-mail
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-21-ara.md](reports/2026-12-23-faz-21-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20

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
| 21 | Everyday records | active |

## Phase 21 — Everyday records

| Step | Status | Commit |
| --- | --- | --- |
| [01-copy-a-record](steps/faz-21/01-copy-a-record.md) | done | 6a04367 |
| [01b-look-base](steps/faz-21/01b-look-base.md) | done | 0fd1d37 |
| [01c-look-records](steps/faz-21/01c-look-records.md) | done | e3095b0 |
| [01d-look-dashboard](steps/faz-21/01d-look-dashboard.md) | done | 4144010 |
| [02a-trash-api](steps/faz-21/02a-trash-api.md) | done | fbd9e1d |
| [02b-trash-ui](steps/faz-21/02b-trash-ui.md) | done | beda287 |
| [03-reports-by-mail](steps/faz-21/03-reports-by-mail.md) | pending | |
| [04-public-forms](steps/faz-21/04-public-forms.md) | pending | |
| [05-studio-leftovers](steps/faz-21/05-studio-leftovers.md) | pending | |
| [06-phase-21-close](steps/faz-21/06-phase-21-close.md) | pending | |

## Latest handoff notes

### faz-21/02b — done (beda287, c0283d2)

- Has: `UndoProvider`/`useUndo` (ui app/undo.tsx), `/<object>/_deleted` (app/trash.tsx, model/trash.ts `loadDeleted`, `restoreProblems`), source `deleted`/`restore`, `renderDeleted`, `keep_deleted` in the studio's app settings
- Next step uses: nothing from here; UI code is at 333.2 of 340 KB, so trim before adding screens
- Run: `npx vitest run packages/ui/src/app/trash.test.tsx`
- Decision: D-228 (the notice has no timer; text renderers only from `@specdesk/ui/node`)
- Open: an undo of many records restores one at a time; the Deleted list has search but no filters

### faz-21/02a — done (fbd9e1d)

- Has: `records.restore`, `list({deleted: true})` (core data/records.ts), `purgeDeleted`/`purgeJob` (data/trash.ts), `keep_deleted` in app.yaml, hook `after_restore`, audit action and timeline kind `restore`
- Next step uses: `GET /<object>/_deleted` (list filters; rows with `deleted_at`, `deleted_by` = user id), `POST /<object>/<id>/_restore` → the record, or 422 with DV023/DV024 issues; live event action `restore`
- Run: `npx vitest run packages/server/src/trash.test.ts` (also on PostgreSQL with SPECDESK_TEST_DATABASE_URL)
- Decision: D-227 (files stay with a deleted record; restored as it was)
- Open: two deleted records that link to each other are never purged; `serve --demo` runs no jobs; 334 of 340 KB used, 02b must trim first

### faz-21/01d — done (4144010)

- Has: `KpiModel.trend` and `news`, `gridRows`/`shareRows` (model/dashboard.ts), `Trend`, `Legend` and the donut total (app/charts.tsx), `.sd-band` (tokens.css), `better: up|down` on kpi and compare
- Next step uses: nothing of this; 02 starts from its own file
- Run: `node scripts/ui-visual.mjs --only dashboard`
- Decision: D-226 (compare is gray without `better`)
- Open: 334 of 340 KB used; steps 02–05 add screens, so the first of them that passes the budget has to trim or decide

## Tried and dropped
- (none)
