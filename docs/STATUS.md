# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-order-and-leftovers
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-19-faz-sonu.md](reports/2026-12-23-faz-19-faz-sonu.md)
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
| [01-order-and-leftovers](steps/faz-20/01-order-and-leftovers.md) | pending | |
| [02-people](steps/faz-20/02-people.md) | pending | |
| [03-as-a-role](steps/faz-20/03-as-a-role.md) | pending | |
| [04-several-choices](steps/faz-20/04-several-choices.md) | pending | |
| [05-fewer-steps](steps/faz-20/05-fewer-steps.md) | pending | |
| [06-phase-20-close](steps/faz-20/06-phase-20-close.md) | pending | |

## Latest handoff notes

### faz-19/06-phase-19-close — done (a6e5c19)

- Has: phase-end report 2026-12-23-faz-19-faz-sonu.md, Phase 20 steps in docs/steps/faz-20, nightly 51288853562 green (5 of 5, with the studio script)
- Next step uses: gaps named in packages/evals/results/README.md (faz-19/05)
- Decision: D-213
- Open: release decisions and a try on a real phone → user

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

## Tried and dropped
- (none)
