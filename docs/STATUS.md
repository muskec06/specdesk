# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02a-worked-out-unless-typed
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-31-faz-39-faz-sonu.md](reports/2026-12-31-faz-39-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39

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
| 40 | Less code for the usual | active |

## Phase 40 — Less code for the usual

| Step | Status | Commit |
| --- | --- | --- |
| [01a-rules-that-know-the-week](steps/faz-40/01a-rules-that-know-the-week.md) | done | 02f57d8 |
| [01b-not-while-another-is-open](steps/faz-40/01b-not-while-another-is-open.md) | done | a77a072 |
| [02a-worked-out-unless-typed](steps/faz-40/02a-worked-out-unless-typed.md) | pending | |
| [02b-worked-out-in-rows](steps/faz-40/02b-worked-out-in-rows.md) | pending | |
| [03-what-only-a-screen-does](steps/faz-40/03-what-only-a-screen-does.md) | pending | |
| [04-words-to-the-end](steps/faz-40/04-words-to-the-end.md) | pending | |
| [05-phase-40-close](steps/faz-40/05-phase-40-close.md) | pending | |

## Latest handoff notes

### faz-40/01b — done (a77a072)

- What there is: `checks.<name>: { none, where, on?, message, field? }`, in the model `ObjectDef.guards` (`canonicalGuards` in spec/src/checks.ts, `checkFilled` in load.ts, SD056); `askOthers` in core/src/data/records.ts asks it after the write, behind a lock on the values named with `=`; refused with DV029.
- The studio shows such a rule and keeps it, also when a field is renamed (`others` of `RuleRow`, `ruleAsks`); it is written in the file.
- Run: `npx vitest run packages/core/src/data/others.test.ts packages/ui/src/app/checks-editor.test.tsx`
- Decision: D-381.
- Open: a record that begins to meet the filter by a change of its own is not looked for; `tool-loans` keeps its hook, as its brief wants an error code of its own.

### faz-40/01a — done (02f57d8)

- What there is: `weekday(d)` (1 Monday to 7 Sunday), `month(d)`, `year(d)` in spec/src/expr.ts (`DAY_PARTS`), of a day or of a time on the clock of the app.
- For the next step: a set of a transition reads them (`packages/core/src/data/week.test.ts`).
- Run: `npx vitest run packages/spec/src/expr.test.ts packages/core/src/data/week.test.ts`
- Decision: D-380.
- Open: step 01 was split, 01b has the rule about other records.

### faz-39/06 — done (862f257)

- What there is: `tool-loans` with less code and the evals of `packages/evals/results` (2026-12-31), an acceptance run with a music school, a review of the phase (two high, two medium, four low, all mended), the plan of phase 40.
- Mended: SD048 looks at `{link.field}`; `checkExpr` looks at each side once; a dotted title goes by the view of the reader (`records.ts`, `readableWords`); `trial` tries again and gives way (`lock_timeout`); `writeDueEmails({ after })`; `platformFits` before a trial.
- For the next step: 40/01 adds functions in spec/src/expr.ts (`FUNCTIONS`, `checkCall`) and needs them in the browser too; the start package has 1.4 KB left.
- Run: `npx vitest run packages/cli/src/notice-far.test.ts packages/cli/src/trial.test.ts packages/spec/src/expr.test.ts`
- Open: weekday and `$today` in counts need a hook; emails are turned on from a screen only; phase 40 has both.

## Tried and dropped
- (none)
