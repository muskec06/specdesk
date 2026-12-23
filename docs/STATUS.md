# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-phase-19-close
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
| [03b-views-and-filters](steps/faz-19/03b-views-and-filters.md) | done | b6214db |
| [03c-filters-in-words](steps/faz-19/03c-filters-in-words.md) | done | 5508871 |
| [04-build-in-studio](steps/faz-19/04-build-in-studio.md) | done | 0f04dda |
| [05-agent-eval](steps/faz-19/05-agent-eval.md) | done | 2b1c6d0 |
| [06-phase-19-close](steps/faz-19/06-phase-19-close.md) | pending | |

## Latest handoff notes

### faz-19/05-agent-eval — done (2b1c6d0)

- Has: packages/evals/results/README.md (tables; Haiku, six tasks: 42 calls in faz-17, now 44 and 50, all pass; helpdesk with Sonnet 27/27, 70 calls against 59), task `tones-offline`; hints for form `layout` (spec/issues.ts), `sort` in a filter (VW004), views patched in the object file; `render /<object>/<record number>`
- Next step uses: the gaps the helpdesk agent named, for the next phase plan: a select sorts by its text and not by option order; list blocks have no `sort`; no menu per role; no multi-select; `data` cannot act as another role
- Run: `node packages/evals/dist/agent-cli.js prepare|brief|tools|call|score`
- Decision: none; the texts were not shortened, they show no cost in the runs
- Open: one run per cell, so a small slowdown cannot be ruled out; score an app only once (the checks insert records)

### faz-19/04-build-in-studio — done (0f04dda)

- Has: scripts/ui-studio.mjs (scaffold → loan app in 118 actions, used as manager and staff, `check` without warnings; nightly ui-smoke, studio-out/); DELETE `/_studio/object/<name>` (`deleteObject` in cli/studio.ts), app/delete-button.tsx, `removePageOps`; docs/site/first-app-studio.md. Dead ends fixed: the example object could not go, records showed ids (no title field), a new object's list broke when a field went, no menu or page without `views/_app.yaml`, two buttons "Create", tables wider than the panel, cut transition labels.
- Next step uses: `scaffoldObject(dir, name, fields, { views })` writes `title_field` for agents too; `withTitle(head, ops)`
- Run: `node scripts/ui-studio.mjs` (after build and build:app, under a minute)
- Decision: D-212
- Open: 52 of the 118 actions are fields; a new object gives every role all rights; roles, options and sums are typed text; people are added with `admin`, not in the app; "1 cards"; total UI code 330.4 of 340 KB

### faz-19/03c-filters-in-words — done (5508871)

- Has: model/conditions.ts (`parseConditions`, `conditionsText`, `condFields`, `refFields`, `condOps`), app/condition-editor.tsx (`ConditionEditor`), used by view filters, page blocks, form rules, row rules, transition `if` and link filters
- Next step uses: the whole studio; step 04 builds an app only there and lists what still needs YAML
- Run: npx vitest run packages/ui/src/app/condition-editor.test.tsx packages/ui/src/model/conditions.test.ts
- Decision: D-211; report measures, computed fields and `set` values stay typed text
- Open: `or` and sums stay text; a new object gives every role all rights; total UI code 329.6 of 340 KB; a child table test timed out once beside three other jobs, passes in 1.7 s alone

## Tried and dropped
- (none)
