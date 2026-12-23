# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01d-look-dashboard
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-20-faz-sonu.md](reports/2026-12-23-faz-20-faz-sonu.md)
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
| [01d-look-dashboard](steps/faz-21/01d-look-dashboard.md) | pending | |
| [02-trash](steps/faz-21/02-trash.md) | pending | |
| [03-reports-by-mail](steps/faz-21/03-reports-by-mail.md) | pending | |
| [04-public-forms](steps/faz-21/04-public-forms.md) | pending | |
| [05-studio-leftovers](steps/faz-21/05-studio-leftovers.md) | pending | |
| [06-phase-21-close](steps/faz-21/06-phase-21-close.md) | pending | |

## Latest handoff notes

### faz-21/01c — done (e3095b0)

- Has: `FormViewModel.reading` and `summary` (model/views.ts `summaryOf`), Edit and `Summary` in form.tsx, `CardBody` in board.tsx, column `sum` (model/board.ts), `ctx.tone()` for components
- Next step uses: `sd-card`, `tonesOf`, charts.tsx, dashboard.tsx, model/dashboard.ts
- Run: `node scripts/ui-visual.mjs` (pictures in visual-out/)
- Decision: D-225
- Open: date inputs still show the browser's own format; 333 of 340 KB used, so 01d has about 6 KB

### faz-21/01b — done (0fd1d37)

- Has: accent sidebar (packages/spec/src/theme.ts `navTokens`, `theme.sidebar: light`), `sd-card`/`sd-raised`/`sd-solid`/`shadow-pop` in tokens.css, `BrandMark` (components/logo.tsx), account at the foot of the menu (shell.tsx), two-part sign-in (auth-page.tsx)
- Next step uses: `sd-card` for every surface, tones of statuses (`tone` in the model), form.tsx header, list.tsx, kanban cards
- Run: `node scripts/ui-visual.mjs` (pictures in visual-out/)
- Decision: D-224
- Open: 332 of 340 KB used, so 01c and 01d have about 8 KB; the user has yet to say whether the direction is right

### faz-21/01 — done (6a04367)

- Has: `copyValues`, `formStart`, `copyHref`, `CopyOrigin` (ui model/views.ts); `loadFormData`/`loadFormView` take a `FormStart` ({prefill, copy}); `typing` (app/keys.ts); "Copy" on form, list row bar, key C, palette; `render --text "/<object>/new?_copy=<id|@n>"`.
- Next step uses: the `remove` path in app/form.tsx and `runBulk` (views.ts) for "Undo"; delete and `deleted_at` in core data/records.ts (~1208); sizes 257.9 / 330.2 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/node/views.test.ts packages/ui/src/app/form.test.tsx`; `node scripts/ui-smoke.mjs`
- Decision: D-223 (what a copy leaves out; no server call)
- Open: a value that is empty in the original gets the field's default in the copy, as in any new form

## Tried and dropped
- (none)
