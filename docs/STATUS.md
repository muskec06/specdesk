# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02e-rates-in-percent (03a waits for the user: which project, who takes part, where it runs)
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-01-faz-47-ara.md](reports/2027-01-01-faz-47-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46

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
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | done |
| 26 | Safe and private | done |
| 27 | Ready for 0.3 | done |
| 28 | Fewer hooks | done |
| 29 | Values that stay right | done |
| 30 | Living dashboards | done |
| 31 | From what is there | done |
| 32 | At a glance | done |
| 33 | Live values | done |
| 34 | Rounded off | done |
| 35 | In real hands | done |
| 36 | The first hour | done |
| 37 | To the last mile | done |
| 38 | Sure by itself | done |
| 39 | Told in time | done |
| 40 | Less code for the usual | done |
| 41 | To be relied on | done |
| 42 | What the clinic missed | done |
| 43 | Moving in and moving on | done |
| 44 | Work taken over halfway | done |
| 45 | What belongs together | done |
| 46 | Nothing taken for what it is not | done |
| 47 | A pilot | active |

## Phase 47 — A pilot

| Step | Status | Commit |
| --- | --- | --- |
| [01a-a-role-where-it-holds](steps/faz-47/01a-a-role-where-it-holds.md) | done | fa3ed86 |
| [01b-side-by-side](steps/faz-47/01b-side-by-side.md) | done | 8ded81b |
| [02-quick-to-mend](steps/faz-47/02-quick-to-mend.md) | done | ec65cd5 |
| [02b-lines-in-one-go](steps/faz-47/02b-lines-in-one-go.md) | done | 99b3c53 |
| [02c-narrowed-picks](steps/faz-47/02c-narrowed-picks.md) | done | 82b5e5a |
| [02d-decided-from-the-list](steps/faz-47/02d-decided-from-the-list.md) | done | 1ee4ab3 |
| [02e-rates-in-percent](steps/faz-47/02e-rates-in-percent.md) | pending | |
| [02f-no-parameter-in-vain](steps/faz-47/02f-no-parameter-in-vain.md) | pending | |
| [03a-the-work](steps/faz-47/03a-the-work.md) | waits for the user | |
| [03b-moved-in](steps/faz-47/03b-moved-in.md) | pending | |
| [04-the-month](steps/faz-47/04-the-month.md) | pending | |
| [05-phase-47-close](steps/faz-47/05-phase-47-close.md) | pending | |

## Latest handoff notes

### 02d-decided-from-the-list — done (1ee4ab3, d9ce82f)
- What is there: `myApprovals` (core `data/work.ts`) gives `version` and `others`; UI `model/work.ts` (`facts`, `buttons`), `app/work.tsx` runs them; a row to type in for empty tables (`app/table-editor.tsx`); parts of a closed record whole and in order (`model/form-view.ts`).
- For the next step: numbers are written by `model/format.ts` (`percentText` is there) and typed through `app/widgets.tsx`, `model/paste.ts`, the import of core.
- Run: `npx vitest run packages/ui/src/app/work.test.tsx`
- Decision: D-413 (only steps with `approvals` wait in My work).
- Open: several approvals at once; rates read as 0.05 until 02e.

### 02c-narrowed-picks — done (82b5e5a)
- What exists: `filter: "project={project}"` with `project` fetched: core record-links.ts (`withCopies`, `narrowedByCopy` in `checkLinks`), ui model/fetched.ts (`refValue`, `linkedValue`) and app/narrowed-picker.tsx; `VW025` (`unseenParts` in packages/spec/src/load.ts) warns of parts no form shows; sample data picks again when nothing fits
- For next step: 03a needs the user; the comparison app outside the repo runs with both
- Run: npx vitest run packages/core/src/data/narrowed.test.ts packages/ui/src/app/narrowed-picker.test.tsx
- Decision: D-412
- Open: another project at the request does not ask its lines again; a `checks` rule does

### 02b-lines-in-one-go — done (99b3c53)
- What exists: packages/core/src/data/parts.ts (`createPartSaves`: `insert`/`update` with rows, all or none, errors at `line[2].text`); `_parts` in POST and PATCH (route-parts.ts `splitParts`, at most 500 rows) and in OpenAPI; ui model/part-rows.ts (`withParts`: a `related` with `belongs` is a table field `_<object>`; `loadParts`, `partChanges`, `partIssues`), model/paste.ts, keys and paste in app/table-editor.tsx
- For next step: 02c asks what a picker of a row may filter by; the cells are the widgets of every table
- Run: npx vitest run packages/ui/src/app/part-rows.test.tsx packages/core/src/data/parts.test.ts
- Decision: D-411 (no key in the spec: the link already says it)
- Measured in the pilot app: request with five lines 1 save, before 6; a missing quantity stands at its cell
- Open: above 100 lines, with an own currency or without the right to change the record they stay a list; a copy of a record leaves its lines behind

## Tried and dropped
- (none)
