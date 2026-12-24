# Phase 23 — Money and routine (history)

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-and-leftovers](../steps/faz-23/01-room-and-leftovers.md) | done | 1901db5 |
| [02a-currencies](../steps/faz-23/02a-currencies.md) | done | c1ef48e |
| [02b-currencies-in-use](../steps/faz-23/02b-currencies-in-use.md) | done | a0a369f |
| [03-recurring-records](../steps/faz-23/03-recurring-records.md) | done | f98fd0a |
| [04-excel-files](../steps/faz-23/04-excel-files.md) | moved to 24/01 | |
| [05-correct-a-closed-record](../steps/faz-23/05-correct-a-closed-record.md) | done | f1f5169 |
| [06-phase-23-close](../steps/faz-23/06-phase-23-close.md) | done | fc0fa64 |

## Handoff notes

### faz-23/01 — done (1901db5)

- Has: later screens through `lazyPage` (screens.tsx, app.tsx, list.tsx), i18n-studio.ts (texts and `t` of the studio), new measures in scripts/bundle-size.mjs; `daySpans`/`meetsSpans` in spec filter.ts and the condition `days` in core; `loopsOf` in records.ts + `loops` of a tree's top; hold and edge scroll in app/gantt.tsx
- Next step uses: 19 KB of room at the start, 14 KB for the studio; a new screen goes through `lazyPage`; a text used only by the studio goes to i18n-studio.ts
- Run: `node scripts/bundle-size.mjs`, `node scripts/ui-gantt.mjs`, `npx vitest run packages/cli/src/timezone.test.ts packages/core/src/data/tree.test.ts`
- Decision: D-246 (a day on a datetime is the whole day), D-247 (size budget; `@specdesk/ui` gives only types of later screens)
- Open: a tree with loops reads all its links for each level until they are repaired; real phone, captcha, penetration test, release answers → user

### faz-23/02a — done (c1ef48e)

- Has: app.yaml `currencies` + `rates`, object `currency: { field, date }`, money `currency: app` (SD050); `Field.currency_field`, `currencyOf` and `inAppCurrency` in spec currency.ts; `rateOf` in core records.ts (`aggregate` converts, DA016 names the record without a rate); `formatValue(field, value, fmt, record)` and `measured` in ui format.ts, `note` on reports and tiles
- Next step uses: PLANNED in studio-coverage.test.ts (four keys), board.ts (`mixed`), sample.ts (needs rates), activity.ts `valueText` (no record there: amounts without a sign)
- Run: `npx vitest run packages/cli/src/currencies.test.ts packages/spec/src/currency.test.ts`
- Decision: D-248 (currency set per object, rates are ordinary records); step split into 02a/02b; `specdesk schema` may be 3740 characters
- Open: 50k records over 3.6k rates take 0.8 s to sum; a missing rate shows as a code line on the screen (02b); no example uses it yet

### faz-23/02b — done (a0a369f)

- Has: `examples/quotes`; studio app settings (`currencies`, `rates`, MakeRates in app-editor.tsx) and object settings (`currencyOps`, `withTitle` follows renames); `sampleRates` in core sample.ts; `currencyTrail`/`proposedRecord` in ui activity.ts; board sums of mixed columns through `aggregate`; `sign` on Widget; the DA016 sentence in ErrorState; eval task second-currency
- Next step uses: `copyValues` in ui views.ts (D-223), report-mails.ts in core/server/cli as the pattern for a person's own schedule
- Run: `npx vitest run packages/cli/src/quotes.test.ts packages/ui/src/app/app-editor.test.tsx`
- Decision: a rates object gets monthly sample rates for 26 months; the amount editor shows the code only where records may differ
- Open: fixed on the way: fields in short form (`qty: int`) had no type in the studio; ui-studio-fit waited for requests a navigation had cut

### faz-23/03 — done (f98fd0a)

- Has: `repeat: true` on an object; `copy.ts` in spec (`copyValues`, `repeatDay`, `nextRepeat`, `alongWith`); `data/repeats.ts` in core (`createRepeats`, `makeRepeats`, job `sd:repeats` at 00:05), table `sd_core.repeats` (schema 15); routes in server repeats.ts; app/repeat.tsx (dialog), app/repeats.tsx (`/<object>/_repeats`); purchase requests of the example repeat
- Next step uses: `export.ts`, `import.ts` in core; `reportCsv` in ui report.ts; outbox and report-mails for the attachment
- Run: `npx vitest run packages/core/src/data/repeats.test.ts packages/ui/src/app/repeat.test.tsx`
- Decision: D-249 (rhythm set per record by a person, days counted from the first, refusals stay due)
- Open: PL037 is one code for every bad rhythm; a run makes 60 copies of one record at most

### faz-23/05 — done (f1f5169)

- Has: `workflow.amend: { from, roles }`; fields `amends`, `replaced_by`; `records.amend` in core (DA017, DA018, DV026), `POST /<object>/<id>/_amend`, MCP `data` op `amend` (a proposal on real data); Correct button and links in app/form.tsx, studio setting; `currentOnly` in spec filter.ts leaves replaced records out of reports, tiles, boards, calendars and link pickers; purchase orders of the example can be corrected
- Next step uses: eval task for `amend`, `repeat`, `currency`
- Run: `node scripts/ui-amend.mjs` (nightly), `npx vitest run packages/core/src/data/amend.test.ts packages/ui/src/app/amend.test.tsx`
- Decision: D-250; platform schema 16; 23/04 waits, see the table: its reader and writer are on `wip/04-excel-files`, not wired or tested
- Open: lists still show replaced records, marked; links from other records keep pointing at the old one; the wip branch must use DA019 and D-252

### faz-23/06 — done (fc0fa64)

- Has: eval tasks `second-currency` and `correct-invoice` (data check op `amend`), results after phase 23 (packages/evals/results/README.md); `schema hooks` starts with what needs no hook, `repeat` has a line; steps of Phase 24
- Next step uses: branch `wip/04-excel-files`: `packages/core/src/xlsx/{zip,write,read}.ts`, edits to export.ts and import.ts; it needs main merged, DA019 and D-252
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-251 (Phase 24: Excel files, reminders from dates, approval by several, offline drafts, calendar feed)
- Open: a feature that is only a name in the schema's list of keys is not found by agents; states cannot be locked without a hook (24/03); real phone, captcha, penetration test, release answers → user
