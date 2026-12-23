# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02-trash
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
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
| [01b-look-base](steps/faz-21/01b-look-base.md) | pending | |
| [01c-look-records](steps/faz-21/01c-look-records.md) | pending | |
| [01d-look-dashboard](steps/faz-21/01d-look-dashboard.md) | pending | |
| [02-trash](steps/faz-21/02-trash.md) | pending | |
| [03-reports-by-mail](steps/faz-21/03-reports-by-mail.md) | pending | |
| [04-public-forms](steps/faz-21/04-public-forms.md) | pending | |
| [05-studio-leftovers](steps/faz-21/05-studio-leftovers.md) | pending | |
| [06-phase-21-close](steps/faz-21/06-phase-21-close.md) | pending | |

## Latest handoff notes

### faz-21/01 — done (6a04367)

- Has: `copyValues`, `formStart`, `copyHref`, `CopyOrigin` (ui model/views.ts); `loadFormData`/`loadFormView` take a `FormStart` ({prefill, copy}); `typing` (app/keys.ts); "Copy" on form, list row bar, key C, palette; `render --text "/<object>/new?_copy=<id|@n>"`.
- Next step uses: the `remove` path in app/form.tsx and `runBulk` (views.ts) for "Undo"; delete and `deleted_at` in core data/records.ts (~1208); sizes 257.9 / 330.2 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/node/views.test.ts packages/ui/src/app/form.test.tsx`; `node scripts/ui-smoke.mjs`
- Decision: D-223 (what a copy leaves out; no server call)
- Open: a value that is empty in the original gets the field's default in the copy, as in any new form

### faz-20/06 — done (4c3e6a8)

- Has: eval task `choices-order`, `in_order` in render checks, results after phase 20 (evals/results/README.md); `strictArguments` (cli mcp.ts); `spec_patch` starts a views file; bench second try.
- Next step uses: `HIDDEN` and the create path in core data/records.ts, ui app/form.tsx and list-tools.tsx (record menu); sizes 257.1 / 329.3 KB of 300 / 340.
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`; `node scripts/bench.mjs`
- Decision: D-220 (unknown arguments refused), D-221 (Phase 21), D-222 (bench second try)
- Open: the slow first page in two nightly runs is not explained; the last hints are not measured with agents; release decisions and a try on a real phone → user

### faz-20/05b — done (e81b4ee)

- Has: `Choice` (app/choice.tsx), `MeasureEditor` (app/measure-editor.tsx), `measureText` (model/view-editor.ts), `optionListOps`/`renameOptionOps`/`fetchable`/`savedNames` (model/object-editor.ts); `SortEditor system={false}`; `Notify` in access-editor.tsx.
- Next step uses: nothing new; sizes 257.1 / 329.3 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/app`; `node scripts/ui-studio.mjs` (82 actions)
- Decision: D-219 (a saved option keeps its value, its label changes)
- Open: fields of an object not applied yet are not offered to blocks and copied fields; file types, sample values, `set` values, links and page actions are still typed

## Tried and dropped
- (none)
