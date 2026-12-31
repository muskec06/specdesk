# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03-what-only-a-screen-does
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-31-faz-40-ara.md](reports/2026-12-31-faz-40-ara.md)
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
| [02a-worked-out-unless-typed](steps/faz-40/02a-worked-out-unless-typed.md) | done | cf433a1 |
| [02b-worked-out-in-rows](steps/faz-40/02b-worked-out-in-rows.md) | done | d92f375 |
| [03-what-only-a-screen-does](steps/faz-40/03-what-only-a-screen-does.md) | pending | |
| [04-words-to-the-end](steps/faz-40/04-words-to-the-end.md) | pending | |
| [05-phase-40-close](steps/faz-40/05-phase-40-close.md) | pending | |

## Latest handoff notes

### faz-40/02b — done (d92f375)

- What there is: `default: "= …"` on fields of a table: `computeRows(def, table, rows, now, { rows, made, stored })`, `rowWorkedOut`, `bareRows` and `bareDoc` (copies, corrections) in spec/src/compute.ts; `withComputed` in core/src/data/records.ts remembers the rows of its first pass for hooks; `rows[].worked` of `FormField`, `raw` and `bare` of `TableEditor`.
- For the next step: 40/03 is about commands and needs nothing of this; the start package is at 239.4 of 240 KB, so 40/04 has to take something out before it puts words in.
- Run: `npx vitest run packages/core/src/data/worked.test.ts packages/ui/src/app/form-worked.test.tsx`
- Decision: D-383.
- Open: a worked out cell of a line has no mark of its own, only a typed one tells what it would be.

### faz-40/02a — done (7e52af4, cf433a1)

- What there is: `default: "= lent_on + 14"` → `Field.worked` (`workedText` in spec/src/expr.ts, `computeTop(def, doc, now, earlier)` and `workedOut` in spec/src/compute.ts, SD062); `withComputed` in core/src/data/records.ts keeps what was typed over hooks and checks what was worked out; `FormField.worked` and its line under the input in form.tsx; `valid_until` of the quotes example.
- For the next step: `Step.open` in `computePlan`; `computeRows` has no rows from before yet; the start package has 0.9 KB left.
- Run: `npx vitest run packages/core/src/data/worked.test.ts packages/ui/src/app/form-worked.test.tsx`
- Decision: D-382.
- Open: rows of tables are refused (02b); a renamed field in a formula is told by `check`, not rewritten, as for `computed`.

### faz-40/01b — done (a77a072)

- What there is: `checks.<name>: { none, where, on?, message, field? }`, in the model `ObjectDef.guards` (`canonicalGuards` in spec/src/checks.ts, `checkFilled` in load.ts, SD056); `askOthers` in core/src/data/records.ts asks it after the write, behind a lock on the values named with `=`; refused with DV029.
- The studio shows such a rule and keeps it, also when a field is renamed (`others` of `RuleRow`, `ruleAsks`); it is written in the file.
- Run: `npx vitest run packages/core/src/data/others.test.ts packages/ui/src/app/checks-editor.test.tsx`
- Decision: D-381.
- Open: a record that begins to meet the filter by a change of its own is not looked for; `tool-loans` keeps its hook, as its brief wants an error code of its own.

## Tried and dropped
- (none)
