# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04d-form-studio
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-21-ara-2.md](reports/2026-12-23-faz-21-ara-2.md)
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
| [03-reports-by-mail](steps/faz-21/03-reports-by-mail.md) | done | 0e9ac93 |
| [03b-security-review](steps/faz-21/03b-security-review.md) | done | 33ce676 |
| [04a-form-api](steps/faz-21/04a-form-api.md) | done | 588cb45 |
| [04b-form-screen](steps/faz-21/04b-form-screen.md) | done | ba6df0b |
| [04c-load-test](steps/faz-21/04c-load-test.md) | done | a39ed41 |
| [04d-form-studio](steps/faz-21/04d-form-studio.md) | pending | |
| [05-studio-leftovers](steps/faz-21/05-studio-leftovers.md) | pending | |
| [06-phase-21-close](steps/faz-21/06-phase-21-close.md) | pending | |

## Latest handoff notes

### faz-21/04c — done (a39ed41)

- Has: `scripts/load.mjs` (nightly bench job, report only), index `<table>_newest_idx` (`schema/physical.ts`), `LIVE_GAP` + `batcher(flush, ms, gap)` (`ui/src/model/live.ts`), `WriteOptions.latest`, `ctx.records.update` without `version`; numbers in docs/site/deploy.md
- Next step uses: 04d nothing of it; the UI total is 338.7 of 340 KB
- Run: `DATABASE_URL=postgres://... node scripts/load.mjs` (empty database, about 5 minutes)
- Decision: D-234 (index, gap), D-235 (hook updates)
- Open: the row count of a long list is now its main cost (about 20 ms at 100k); all screens refetch together on the first change after a quiet time (slowest answer 1.3 s at 200 people)

### faz-21/04b — done (ba6df0b)

- Has: `/f/<name>` (`app/public-form.tsx`, own route outside `Root`, lazy), `source.form`/`sendForm`, `FilePicker` + `fileProblem` shared with file-field.tsx, `renderPublicForm`, `formInfo` (server), palette command, `scripts/ui-form.mjs` (nightly)
- Next step uses: 04c `packages/cli` serve on PostgreSQL; 04d `app.forms` in the model and `formInfo` for a preview
- Run: `node scripts/ui-form.mjs` (after build and build:app); `npx vitest run packages/ui/src/app/public-form.test.tsx`
- Decision: the studio part became 04d: about 1 KB is left of the UI's 340 KB, so room comes first
- Open: a form shows the labels of the object's fields ("Sender" instead of "Your name"); a visitor who loses the network after sending may send twice

### faz-21/04a — done (588cb45)

- Has: `forms` in app.yaml (spec `public-forms.ts`, FM001–FM004; `PublicFormDef`), `server/forms.ts` (`formRoutes`, `FORM_LIMITS`), `FileService.insert` (record and files at once), `forms.contact` in the helpdesk, docs/site/forms.md
- Next step uses: `GET /api/v1/_forms/<name>?tenant=` → label, intro, thanks, fields, trap, limits; `POST` JSON or multipart (`_values` + files); 422 issues carry the bare field name; 429 AP008 with Retry-After
- Run: `npx vitest run packages/server/src/forms.test.ts packages/spec/src/public-forms.test.ts`
- Decision: D-232 (create-only role, silent answers), D-233 (linear checks of typed values)
- Open: no captcha (outside service); many addresses can use up a form's 500 per hour; the page `/f/<name>` and the studio come in 04b, with about 5 KB left in the UI budget

## Tried and dropped
- (none)
