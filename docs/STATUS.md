# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-phase-20-close
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-20-ara.md](reports/2026-12-23-faz-20-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19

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
| 20 | People and daily use | active |

## Phase 20 — People and daily use

| Step | Status | Commit |
| --- | --- | --- |
| [01-order-and-leftovers](steps/faz-20/01-order-and-leftovers.md) | done | 7167613 |
| [02a-people-api](steps/faz-20/02a-people-api.md) | done | 0451018 |
| [02b-people-screen](steps/faz-20/02b-people-screen.md) | done | 0907bbe |
| [03-as-a-role](steps/faz-20/03-as-a-role.md) | done | 8af4037 |
| [04-several-choices](steps/faz-20/04-several-choices.md) | done | 81c9f3c |
| [05a-fewer-steps](steps/faz-20/05a-fewer-steps.md) | done | 34c8135 |
| [05b-pickers](steps/faz-20/05b-pickers.md) | done | e81b4ee |
| [06-phase-20-close](steps/faz-20/06-phase-20-close.md) | pending | |

## Latest handoff notes

### faz-20/05b — done (e81b4ee)

- Has: `Choice` (app/choice.tsx), `MeasureEditor` (app/measure-editor.tsx), `measureText` (model/view-editor.ts), `optionListOps`/`renameOptionOps`/`fetchable`/`savedNames` (model/object-editor.ts); `SortEditor system={false}`; `Notify` in access-editor.tsx.
- Next step uses: nothing new; sizes 257.1 / 329.3 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/app`; `node scripts/ui-studio.mjs` (82 actions)
- Decision: D-219 (a saved option keeps its value, its label changes)
- Open: fields of an object not applied yet are not offered to blocks and copied fields; file types, sample values, `set` values, links and page actions are still typed

### faz-20/05a — done (34c8135)

- Has: `app/new-fields.tsx` (`NewFields`, `useTargets`), `newFieldsOps`, `nameFrom`, `labelFor`, `shortFields` (ui model/object-editor.ts); "Create and add another"; `newWorkflowOps` with a transition per option; pickers that add at once (view, block, menu group, condition); lists without TanStack Table.
- Next step uses: `RolePicks`/`Picks`, `SortEditor`, `FieldLine` in app/object-editor.tsx (settings still typed); sizes 256.9 / 327.3 KB of 300 / 340.
- Run: `node scripts/ui-studio.mjs` (82 actions, fails above 85; pictures in studio-out/)
- Decision: D-218; step 05 split, typed settings are 05b
- Open: labels made while the studio is in Turkish are written as `{ tr: … }`; the text form of objects not applied yet shows names, not labels, in the side list

### faz-20/04 — done (81c9f3c)

- Has: field type `multiselect` (jsonb list, `[has]=a,b`, SD049) through spec, migration (text with commas splits), import, export, OpenAPI, forms, lists, boards, filter bar and studio; the helpdesk article tags use it. Fixed on the way: `multiple` attachments could not be written on PostgreSQL (`stored` in data/records.ts).
- Next step uses: `Picks` (ui components/picks.tsx: checkbox group, also behind `RolePicks`), `CellText` with `cell.badges`.
- Run: `npx vitest run packages/core/src/data/multiselect.test.ts` (nightly also on PostgreSQL).
- Decision: D-217.
- Open: the UI is 338.5 of 340 KB gzip in total, so 20/05 has to trim first. Tests leave folders in the temp directory (42 GB after many runs in one container).

## Tried and dropped
- (none)
