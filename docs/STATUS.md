# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04-build-in-studio
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-22-faz-18-faz-sonu.md](reports/2026-12-22-faz-18-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18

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
| 19 | Studio | active |

## Phase 19 — Studio

| Step | Status | Commit |
| --- | --- | --- |
| [01-leftovers](steps/faz-19/01-leftovers.md) | done | 3fbaf3d |
| [02-studio-gaps](steps/faz-19/02-studio-gaps.md) | done | 05d9358 |
| [03a-rules-and-tables](steps/faz-19/03a-rules-and-tables.md) | done | db47214 |
| [03b-views-and-filters](steps/faz-19/03b-views-and-filters.md) | done | b6214db |
| [03c-filters-in-words](steps/faz-19/03c-filters-in-words.md) | done | 5508871 |
| [04-build-in-studio](steps/faz-19/04-build-in-studio.md) | pending | |
| [05-agent-eval](steps/faz-19/05-agent-eval.md) | pending | |
| [06-phase-19-close](steps/faz-19/06-phase-19-close.md) | pending | |

## Latest handoff notes

### faz-19/03c-filters-in-words — done (5508871)

- Has: model/conditions.ts (`parseConditions`, `conditionsText`, `condFields`, `refFields`, `condOps`), app/condition-editor.tsx (`ConditionEditor`), used by view filters, page blocks, form rules, row rules, transition `if` and link filters
- Next step uses: the whole studio; step 04 builds an app only there and lists what still needs YAML
- Run: npx vitest run packages/ui/src/app/condition-editor.test.tsx packages/ui/src/model/conditions.test.ts
- Decision: D-211; report measures, computed fields and `set` values stay typed text
- Open: `or` and sums stay text; a new object gives every role all rights; total UI code 329.6 of 340 KB; a child table test timed out once beside three other jobs, passes in 1.7 s alone

### faz-19/03b-views-and-filters — done (b6214db)

- Has: `newViewOps`/`newViewsFile`, `calendarOps`, `print*Ops`, board `limits` (model/view-editor.ts); app/view-forms.tsx (`CalendarForm`, `PrintForm`, `FieldSelect`); `FirstViews` (view-editor.tsx); `StudioPreview` (studio-draft.tsx); `hiddenOps` (menu-editor.ts); `pictureOps` (page-editor.ts)
- Next step uses: every filter is an `Input` with `studio.filter` (view-editor.tsx, view-forms.tsx, page-editor.tsx); parsing in model/filters.ts; `modelRows` for fields of package objects
- Run: npx vitest run packages/ui/src/app/view-types.test.tsx
- Decision: D-210; filters in words split off to 03c; interim report written
- Open: `PLANNED` is empty; a new object gives every role all rights; total UI code 325.6 of 340 KB

### faz-19/03a-rules-and-tables — done (db47214)
- Has: `FieldRow.path`/`ref`/`children` (model/object-editor.ts; every op uses `path`), `FieldsTable` for fields and child columns, `Conditions` in access-editor.tsx (`if`, `require`, `set`), app/form-extras.tsx (`FormRules`, `RelatedLists`), `relatedChoices`; tests in rules-editor.test.tsx
- Next step uses: `FieldList` (app/field-list.tsx, `ordered={false}` for sets), `openView`/`renderViews` for a new view type, `PLANNED` (only 03b is left); inputs keep a `w-*` class now
- Run: `npx vitest run packages/ui/src/app/rules-editor.test.tsx packages/ui/src/app/studio-coverage.test.ts`
- Decision: a new workflow also sets its field `readonly` (WF006); related lists are offered from the links of the running app, so a new link counts after Apply
- Open: conditions are still typed as query text → 03b; the label of a short arrow in the state diagram is cut

## Tried and dropped
- (none)
