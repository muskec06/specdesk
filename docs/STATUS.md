# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04b-access-rules
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-22-faz-17-ara.md](reports/2026-12-22-faz-17-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16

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
| 17 | Third reference app | active |

## Phase 17 — Third reference app

| Step | Status | Commit |
| --- | --- | --- |
| [01-proposal-checks](steps/faz-17/01-proposal-checks.md) | done | 1051978 |
| [02-helpdesk-build](steps/faz-17/02-helpdesk-build.md) | done | 0e01a80 |
| [03-my-work](steps/faz-17/03-my-work.md) | done | 6c1b945 |
| [04a-dynamic-filters](steps/faz-17/04a-dynamic-filters.md) | done | 0736351 |
| [04b1-row-rules](steps/faz-17/04b1-row-rules.md) | pending | |
| [04b2-field-rules](steps/faz-17/04b2-field-rules.md) | pending | |
| [04c-authoring-gaps](steps/faz-17/04c-authoring-gaps.md) | pending | |
| [05-small-models](steps/faz-17/05-small-models.md) | pending | |
| [06-phase-17-close](steps/faz-17/06-phase-17-close.md) | pending | |

## Latest handoff notes

### faz-17/04a-dynamic-filters — done (0736351)
- Has: spec filter.ts (`resolveValue`, `filterProblem`, `fillFilter`, `filterRefs`, `resolveFilter`), used by check (VW004, SD044), core `parseQuery(def, params, {userId, now})`, `checkLinks`/`dependentLinks` in records.ts, the form (`clearedLinks`, `Widget valueOf`) and the fake source; form `related` takes `match`
- Next step uses: `parseQuery` with a context for a permission's row filter (`$user` works there), records.ts `rowScope`, core permissions.ts `Access`
- Run: `npx vitest run packages/spec/src/filter.test.ts packages/ui/src/app/link-filter.test.tsx packages/cli/src/helpdesk.test.ts`
- Decision: D-194 (`h|d|w` offsets in UTC, empty `{field}` drops its term, no computed or fetched fields); schema text budgets raised by 90 and 70 bytes
- Open: `render` on helpdesk's sample data still crashes (gap 6 → 04c); values a before_save hook writes are not checked against link filters

### faz-17/03-my-work — done (6c1b945)
- Has: core data/work.ts `myWork` (assignments.ts `mine`, proposals.ts `list({decidable})`), `GET /api/v1/_work`; ui model/work.ts `loadWork`, app/work.tsx (`/_work`, count in the menu), `renderWork`, `render --text /_work`; live key `['work']`
- Next step uses: core query.ts `parseQuery` (both callers: records.ts `checkLinks`, link-picker.tsx `pickQuery`), spec load.ts SD044, ui fake-source.ts filters
- Run: `npx vitest run packages/core/src/data/work.test.ts packages/ui/src/app/work.test.tsx`
- Decision: at most 200 of each kind, `more` when there are others; every role sees My work, even one that reads nothing
- Open: apps with custom components show the phone menu button on desktops (CSS order, older bug → 04c)

### faz-17/02-helpdesk-build — done (0e01a80)
- Has: examples/helpdesk (7 objects, built by a Sonnet subagent, hooks corrected by hand), packages/cli/src/helpdesk.test.ts (hooks and job on PGlite), evals builds/helpdesk.yaml, results 2026-12-22-helpdesk-build.jsonl (10/10 checks, 109 calls, 24 errors, 98.9k tokens)
- Gaps by cost (all 14 in examples/helpdesk/README.md): link filter `{field}` silently skipped; no `$user`/now in filters, `check` accepts them; no row-value or field permissions; `ctx.records` undocumented and quiet about mistakes; no user list in `data`; render crash on required readonly sample fields
- Next step uses: core data/assignments (15/02a), proposals.ts `mayDecide`/list, ui proposals.tsx page as the model for `/_work`
- Run: `npx vitest run packages/cli/src/helpdesk.test.ts`
- Decision: step 04 split by gap into 04a (dynamic filters), 04b (access rules), 04c (authoring gaps, rebuild)
- Open: the acceptance checks were too weak (two broken hooks passed); 04c adds checks

## Tried and dropped
- (none)
