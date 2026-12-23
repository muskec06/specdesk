# Phase 19 — history

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-leftovers](../steps/faz-19/01-leftovers.md) | done | 3fbaf3d |
| [02-studio-gaps](../steps/faz-19/02-studio-gaps.md) | done | 05d9358 |
| [03a-rules-and-tables](../steps/faz-19/03a-rules-and-tables.md) | done | db47214 |
| [03b-views-and-filters](../steps/faz-19/03b-views-and-filters.md) | done | b6214db |
| [03c-filters-in-words](../steps/faz-19/03c-filters-in-words.md) | done | 5508871 |
| [04-build-in-studio](../steps/faz-19/04-build-in-studio.md) | done | 0f04dda |
| [05-agent-eval](../steps/faz-19/05-agent-eval.md) | done | 2b1c6d0 |
| [06-phase-19-close](../steps/faz-19/06-phase-19-close.md) | done | a6e5c19 |

## Handoff notes

### faz-19/01-leftovers — done (3fbaf3d)
- Has: ui `model/keeping.ts` (`inTime`, `SLOW`, `CHECK`), `NOT_KEPT` in source.ts shown by `ErrorState`, `dropReads` of the HTTP source, `model/measure-label.ts`, link buttons on hover in table cells, `assets/icon.png` in the three examples; ESLint refuses `addEventListener` inside `useEffect`
- Next step uses: the studio editors `packages/ui/src/model/*-editor.ts` (`TYPE_SETTINGS` in object-editor.ts) and the schemas in packages/spec/src/schema.ts; `theme.icon` has a field already, `icon`, `tone`, `sample`, `offline` have none
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/model/keeping.test.ts`
- Decision: D-208 (slow is not offline: the server is asked first)
- Open: a write on a network that hangs still waits for the browser; components that load after 10 s are missing until a reload; the icons were not seen on a real iPhone

### faz-19/02-studio-gaps — done (05d9358)
- Has: `studio-coverage.test.ts` (462 spec keys: `EDITED`, `YAML_ONLY`, `PLANNED`), ui `model/app-editor.ts` + `app/app-editor.tsx` (/studio/app/settings), `IconSelect`, `CheckList`; object-editor.ts `objectSettingOps`, `optionOps`, `FLAG_SETTINGS`; `viewLabelOps`; field setting texts `studio.set.*` in i18n
- Next step uses: `PLANNED` 03a in the coverage test; `objectFields`/`settingOps` read `fields.<name>` only, so child tables need a path; `Transition`/`transitionOps` in access-editor.ts; `formLayout` in view-editor.ts
- Run: `npx vitest run packages/ui/src/app/studio-coverage.test.ts packages/ui/src/app/app-editor.test.tsx`
- Decision: D-209 (coverage test; what stays in YAML)
- Open: an object without a views file cannot get a view in the studio → 03b; a new object gives every role all rights; list settings are still typed as `a|b`

### faz-19/03a-rules-and-tables — done (db47214)
- Has: `FieldRow.path`/`ref`/`children` (model/object-editor.ts; every op uses `path`), `FieldsTable` for fields and child columns, `Conditions` in access-editor.tsx (`if`, `require`, `set`), app/form-extras.tsx (`FormRules`, `RelatedLists`), `relatedChoices`; tests in rules-editor.test.tsx
- Next step uses: `FieldList` (app/field-list.tsx, `ordered={false}` for sets), `openView`/`renderViews` for a new view type, `PLANNED` (only 03b is left); inputs keep a `w-*` class now
- Run: `npx vitest run packages/ui/src/app/rules-editor.test.tsx packages/ui/src/app/studio-coverage.test.ts`
- Decision: a new workflow also sets its field `readonly` (WF006); related lists are offered from the links of the running app, so a new link counts after Apply
- Open: conditions are still typed as query text → 03b; the label of a short arrow in the state diagram is cut

### faz-19/03b-views-and-filters — done (b6214db)

- Has: `newViewOps`/`newViewsFile`, `calendarOps`, `print*Ops`, board `limits` (model/view-editor.ts); app/view-forms.tsx (`CalendarForm`, `PrintForm`, `FieldSelect`); `FirstViews` (view-editor.tsx); `StudioPreview` (studio-draft.tsx); `hiddenOps` (menu-editor.ts); `pictureOps` (page-editor.ts)
- Next step uses: every filter is an `Input` with `studio.filter` (view-editor.tsx, view-forms.tsx, page-editor.tsx); parsing in model/filters.ts; `modelRows` for fields of package objects
- Run: npx vitest run packages/ui/src/app/view-types.test.tsx
- Decision: D-210; filters in words split off to 03c; interim report written
- Open: `PLANNED` is empty; a new object gives every role all rights; total UI code 325.6 of 340 KB

### faz-19/03c-filters-in-words — done (5508871)

- Has: model/conditions.ts (`parseConditions`, `conditionsText`, `condFields`, `refFields`, `condOps`), app/condition-editor.tsx (`ConditionEditor`), used by view filters, page blocks, form rules, row rules, transition `if` and link filters
- Next step uses: the whole studio; step 04 builds an app only there and lists what still needs YAML
- Run: npx vitest run packages/ui/src/app/condition-editor.test.tsx packages/ui/src/model/conditions.test.ts
- Decision: D-211; report measures, computed fields and `set` values stay typed text
- Open: `or` and sums stay text; a new object gives every role all rights; total UI code 329.6 of 340 KB; a child table test timed out once beside three other jobs, passes in 1.7 s alone

### faz-19/04-build-in-studio — done (0f04dda)

- Has: scripts/ui-studio.mjs (scaffold → loan app in 118 actions, used as manager and staff, `check` without warnings; nightly ui-smoke, studio-out/); DELETE `/_studio/object/<name>` (`deleteObject` in cli/studio.ts), app/delete-button.tsx, `removePageOps`; docs/site/first-app-studio.md. Dead ends fixed: the example object could not go, records showed ids (no title field), a new object's list broke when a field went, no menu or page without `views/_app.yaml`, two buttons "Create", tables wider than the panel, cut transition labels.
- Next step uses: `scaffoldObject(dir, name, fields, { views })` writes `title_field` for agents too; `withTitle(head, ops)`
- Run: `node scripts/ui-studio.mjs` (after build and build:app, under a minute)
- Decision: D-212
- Open: 52 of the 118 actions are fields; a new object gives every role all rights; roles, options and sums are typed text; people are added with `admin`, not in the app; "1 cards"; total UI code 330.4 of 340 KB

### faz-19/05-agent-eval — done (2b1c6d0)

- Has: packages/evals/results/README.md (tables; Haiku, six tasks: 42 calls in faz-17, now 44 and 50, all pass; helpdesk with Sonnet 27/27, 70 calls against 59), task `tones-offline`; hints for form `layout` (spec/issues.ts), `sort` in a filter (VW004), views patched in the object file; `render /<object>/<record number>`
- Next step uses: the gaps the helpdesk agent named, for the next phase plan: a select sorts by its text and not by option order; list blocks have no `sort`; no menu per role; no multi-select; `data` cannot act as another role
- Run: `node packages/evals/dist/agent-cli.js prepare|brief|tools|call|score`
- Decision: none; the texts were not shortened, they show no cost in the runs
- Open: one run per cell, so a small slowdown cannot be ruled out; score an app only once (the checks insert records)

### faz-19/06-phase-19-close — done (a6e5c19)

- Has: phase-end report 2026-12-23-faz-19-faz-sonu.md, Phase 20 steps in docs/steps/faz-20, nightly 51288853562 green (5 of 5, with the studio script)
- Next step uses: gaps named in packages/evals/results/README.md (faz-19/05)
- Decision: D-213
- Open: release decisions and a try on a real phone → user
