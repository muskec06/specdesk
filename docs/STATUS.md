# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03a-after-moving-in
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-31-faz-42-faz-sonu.md](reports/2026-12-31-faz-42-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42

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
| 43 | Moving in and moving on | active |

## Phase 43 — Moving in and moving on

| Step | Status | Commit |
| --- | --- | --- |
| [01-code-that-moves-a-workflow](steps/faz-43/01-code-that-moves-a-workflow.md) | done | 8d2010f |
| [02-said-where-it-is-asked](steps/faz-43/02-said-where-it-is-asked.md) | done | 6ea20a0 |
| [03a-after-moving-in](steps/faz-43/03a-after-moving-in.md) | pending | |
| [03b-saved-from-the-command-line](steps/faz-43/03b-saved-from-the-command-line.md) | pending | |
| [04-release-0-3](steps/faz-43/04-release-0-3.md) | waits for the user | |
| [05-phase-43-close](steps/faz-43/05-phase-43-close.md) | pending | |

## Latest handoff notes

### 02-said-where-it-is-asked — done (6ea20a0)
- What exists: `byName` in core/src/data/query.ts (QL004 of a link: `landlord.name=...`), `partsHint` (SD055, spec/src/load-fields.ts), `CUT_FORMULA` (spec/src/expr.ts), DV028 with what there is now (`BrokenLimit`, core/src/data/rollups.ts), `linkNames` (cli/src/trial.ts), hints in `render`.
- For the next step: `nameOf` and `readDay` are exported from core; `trial()` tells what a run would do; the start of the screens has 0.3 KB left, so new texts go to i18n-more.ts.
- Run: `npx vitest run --project node packages/core/src/data/query.test.ts packages/spec/src/rollup.test.ts`
- Decision: a link filter keeps asking for the id: a name nobody has would be an empty list instead of an error. The first column of an export stays the id where there is no number, so an import finds the record.
- Open: nothing.

### 01-code-that-moves-a-workflow — done (8d2010f)
- What exists: `ctx.records.transition(object, id, name, values?)` in hooks and jobs (core/src/hooks/records.ts; `system` of `RecordService.transition` in record-steps.ts), names of steps in `hooks/_types.d.ts` (`HookRecord<Steps>`), HK005 for a wrong one, `HOOKS_DEEP` = 50 (record-hooks.ts), DV014 with the call for code.
- For the next step: the acceptance run in packages/evals/results/README.md (2026-12-31) lists what needed a second try; words of codes are in core/src/data/validate.ts and spec/src/codes.ts, `say()` in cli/src/hook-names.ts.
- Run: `npx vitest run --project node packages/core/src/hooks/steps.test.ts`
- Decision: D-399 (states and conditions hold for code; roles, approvals and `not_by` are not asked).
- Open: apps with an older `hooks/_types.d.ts` run `specdesk types` once (HK004 says so).

### 06-phase-42-close — done (981c9a5)
- What exists: evals (`packages/evals/results`, 2026-12-31, hours and people), an acceptance run with a letting agency, a review of the phase (one high, five medium, four low, all mended), the plan of phase 43.
- Mended: `fitQuery(..., report)` knows rows of tables (report emails had lost such filters), groups of a field that went; `isDay` (spec/src/zone.ts) refuses 30 February in hooks, `data` and imports; a row keeps only a short name (`NAME_MAX`, core/src/data/audit.ts); names of users compared by the database, never those of integrations; calendar addresses name people; what `serve` says of emails and jobs.
- For the next step: `JobContext` (core/src/hooks/types.ts, jobs/runner.ts) has no way to run a transition; people do it through `records.transition` (core/src/data/record-steps.ts); the app of the acceptance run took its workflow out for it.
- Run: `npx vitest run --project node packages/core/src/data/fit-query.test.ts packages/core/src/hooks/days.test.ts`
- Decision: none new; D-393 to D-398 are in the archive and the digest.
- Open: 43/04 waits for the user's five answers.

## Tried and dropped
- (none)
