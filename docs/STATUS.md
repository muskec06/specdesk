# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02b-currencies-in-use
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-24-faz-22-faz-sonu.md](reports/2026-12-24-faz-22-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22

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
| 23 | Money and routine | active |

## Phase 23 — Money and routine

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-and-leftovers](steps/faz-23/01-room-and-leftovers.md) | done | 1901db5 |
| [02a-currencies](steps/faz-23/02a-currencies.md) | done | c1ef48e |
| [02b-currencies-in-use](steps/faz-23/02b-currencies-in-use.md) | pending | |
| [03-recurring-records](steps/faz-23/03-recurring-records.md) | pending | |
| [04-excel-files](steps/faz-23/04-excel-files.md) | pending | |
| [05-correct-a-closed-record](steps/faz-23/05-correct-a-closed-record.md) | pending | |
| [06-phase-23-close](steps/faz-23/06-phase-23-close.md) | pending | |

## Latest handoff notes

### faz-23/02a — done (c1ef48e)

- Has: app.yaml `currencies` + `rates`, object `currency: { field, date }`, money `currency: app` (SD050); `Field.currency_field`, `currencyOf` and `inAppCurrency` in spec currency.ts; `rateOf` in core records.ts (`aggregate` converts, DA016 names the record without a rate); `formatValue(field, value, fmt, record)` and `measured` in ui format.ts, `note` on reports and tiles
- Next step uses: PLANNED in studio-coverage.test.ts (four keys), board.ts (`mixed`), sample.ts (needs rates), activity.ts `valueText` (no record there: amounts without a sign)
- Run: `npx vitest run packages/cli/src/currencies.test.ts packages/spec/src/currency.test.ts`
- Decision: D-248 (currency set per object, rates are ordinary records); step split into 02a/02b; `specdesk schema` may be 3740 characters
- Open: 50k records over 3.6k rates take 0.8 s to sum; a missing rate shows as a code line on the screen (02b); no example uses it yet

### faz-23/01 — done (1901db5)

- Has: later screens through `lazyPage` (screens.tsx, app.tsx, list.tsx), i18n-studio.ts (texts and `t` of the studio), new measures in scripts/bundle-size.mjs; `daySpans`/`meetsSpans` in spec filter.ts and the condition `days` in core; `loopsOf` in records.ts + `loops` of a tree's top; hold and edge scroll in app/gantt.tsx
- Next step uses: 19 KB of room at the start, 14 KB for the studio; a new screen goes through `lazyPage`; a text used only by the studio goes to i18n-studio.ts
- Run: `node scripts/bundle-size.mjs`, `node scripts/ui-gantt.mjs`, `npx vitest run packages/cli/src/timezone.test.ts packages/core/src/data/tree.test.ts`
- Decision: D-246 (a day on a datetime is the whole day), D-247 (size budget; `@specdesk/ui` gives only types of later screens)
- Open: a tree with loops reads all its links for each level until they are repaired; real phone, captcha, penetration test, release answers → user

### faz-22/06 — done (702b4c2)

- Has: eval task `plan-time`, results after phase 22 (packages/evals/results/README.md); steps of Phase 23
- Next step uses: scripts/bundle-size.mjs (`BUDGET_KB`), app/gantt.tsx, model/tree.ts, datetime filters in core's query
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-245 (Phase 23: currencies, recurring records, Excel files, correcting closed records)
- Open: an example in the schema must look like one (a run took `timezone: Europe/Istanbul` for the app's setting); real phone, captcha, penetration test, release answers → user

## Tried and dropped
- (none)
