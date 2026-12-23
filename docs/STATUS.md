# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03b-views-and-filters
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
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
| [03b-views-and-filters](steps/faz-19/03b-views-and-filters.md) | pending | |
| [04-build-in-studio](steps/faz-19/04-build-in-studio.md) | pending | |
| [05-agent-eval](steps/faz-19/05-agent-eval.md) | pending | |
| [06-phase-19-close](steps/faz-19/06-phase-19-close.md) | pending | |

## Latest handoff notes

### faz-19/03a-rules-and-tables — done (db47214)
- Has: `FieldRow.path`/`ref`/`children` (model/object-editor.ts; every op uses `path`), `FieldsTable` for fields and child columns, `Conditions` in access-editor.tsx (`if`, `require`, `set`), app/form-extras.tsx (`FormRules`, `RelatedLists`), `relatedChoices`; tests in rules-editor.test.tsx
- Next step uses: `FieldList` (app/field-list.tsx, `ordered={false}` for sets), `openView`/`renderViews` for a new view type, `PLANNED` (only 03b is left); inputs keep a `w-*` class now
- Run: `npx vitest run packages/ui/src/app/rules-editor.test.tsx packages/ui/src/app/studio-coverage.test.ts`
- Decision: a new workflow also sets its field `readonly` (WF006); related lists are offered from the links of the running app, so a new link counts after Apply
- Open: conditions are still typed as query text → 03b; the label of a short arrow in the state diagram is cut

### faz-19/02-studio-gaps — done (05d9358)
- Has: `studio-coverage.test.ts` (462 spec keys: `EDITED`, `YAML_ONLY`, `PLANNED`), ui `model/app-editor.ts` + `app/app-editor.tsx` (/studio/app/settings), `IconSelect`, `CheckList`; object-editor.ts `objectSettingOps`, `optionOps`, `FLAG_SETTINGS`; `viewLabelOps`; field setting texts `studio.set.*` in i18n
- Next step uses: `PLANNED` 03a in the coverage test; `objectFields`/`settingOps` read `fields.<name>` only, so child tables need a path; `Transition`/`transitionOps` in access-editor.ts; `formLayout` in view-editor.ts
- Run: `npx vitest run packages/ui/src/app/studio-coverage.test.ts packages/ui/src/app/app-editor.test.tsx`
- Decision: D-209 (coverage test; what stays in YAML)
- Open: an object without a views file cannot get a view in the studio → 03b; a new object gives every role all rights; list settings are still typed as `a|b`

### faz-19/01-leftovers — done (3fbaf3d)
- Has: ui `model/keeping.ts` (`inTime`, `SLOW`, `CHECK`), `NOT_KEPT` in source.ts shown by `ErrorState`, `dropReads` of the HTTP source, `model/measure-label.ts`, link buttons on hover in table cells, `assets/icon.png` in the three examples; ESLint refuses `addEventListener` inside `useEffect`
- Next step uses: the studio editors `packages/ui/src/model/*-editor.ts` (`TYPE_SETTINGS` in object-editor.ts) and the schemas in packages/spec/src/schema.ts; `theme.icon` has a field already, `icon`, `tone`, `sample`, `offline` have none
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/model/keeping.test.ts`
- Decision: D-208 (slow is not offline: the server is asked first)
- Open: a write on a network that hangs still waits for the browser; components that load after 10 s are missing until a reload; the icons were not seen on a real iPhone

## Tried and dropped
- (none)
