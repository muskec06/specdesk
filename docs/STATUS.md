# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-phase-23-close
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-24-faz-23-ara.md](reports/2026-12-24-faz-23-ara.md)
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
| [02b-currencies-in-use](steps/faz-23/02b-currencies-in-use.md) | done | a0a369f |
| [03-recurring-records](steps/faz-23/03-recurring-records.md) | done | f98fd0a |
| [04-excel-files](steps/faz-23/04-excel-files.md) | partial, code on `wip/04-excel-files` | |
| [05-correct-a-closed-record](steps/faz-23/05-correct-a-closed-record.md) | done | f1f5169 |
| [06-phase-23-close](steps/faz-23/06-phase-23-close.md) | pending | |

## Latest handoff notes

### faz-23/05 — done (f1f5169)

- Has: `workflow.amend: { from, roles }`; fields `amends`, `replaced_by`; `records.amend` in core (DA017, DA018, DV026), `POST /<object>/<id>/_amend`, MCP `data` op `amend` (a proposal on real data); Correct button and links in app/form.tsx, studio setting; `currentOnly` in spec filter.ts leaves replaced records out of reports, tiles, boards, calendars and link pickers; purchase orders of the example can be corrected
- Next step uses: eval task for `amend`, `repeat`, `currency`
- Run: `node scripts/ui-amend.mjs` (nightly), `npx vitest run packages/core/src/data/amend.test.ts packages/ui/src/app/amend.test.tsx`
- Decision: D-250; platform schema 16; 23/04 waits, see the table: its reader and writer are on `wip/04-excel-files`, not wired or tested
- Open: lists still show replaced records, marked; links from other records keep pointing at the old one; the wip branch must use DA019 and D-251

### faz-23/03 — done (f98fd0a)

- Has: `repeat: true` on an object; `copy.ts` in spec (`copyValues`, `repeatDay`, `nextRepeat`, `alongWith`); `data/repeats.ts` in core (`createRepeats`, `makeRepeats`, job `sd:repeats` at 00:05), table `sd_core.repeats` (schema 15); routes in server repeats.ts; app/repeat.tsx (dialog), app/repeats.tsx (`/<object>/_repeats`); purchase requests of the example repeat
- Next step uses: `export.ts`, `import.ts` in core; `reportCsv` in ui report.ts; outbox and report-mails for the attachment
- Run: `npx vitest run packages/core/src/data/repeats.test.ts packages/ui/src/app/repeat.test.tsx`
- Decision: D-249 (rhythm set per record by a person, days counted from the first, refusals stay due)
- Open: PL037 is one code for every bad rhythm; a run makes 60 copies of one record at most

### faz-23/02b — done (a0a369f)

- Has: `examples/quotes`; studio app settings (`currencies`, `rates`, MakeRates in app-editor.tsx) and object settings (`currencyOps`, `withTitle` follows renames); `sampleRates` in core sample.ts; `currencyTrail`/`proposedRecord` in ui activity.ts; board sums of mixed columns through `aggregate`; `sign` on Widget; the DA016 sentence in ErrorState; eval task second-currency
- Next step uses: `copyValues` in ui views.ts (D-223), report-mails.ts in core/server/cli as the pattern for a person's own schedule
- Run: `npx vitest run packages/cli/src/quotes.test.ts packages/ui/src/app/app-editor.test.tsx`
- Decision: a rates object gets monthly sample rates for 26 months; the amount editor shows the code only where records may differ
- Open: fixed on the way: fields in short form (`qty: int`) had no type in the studio; ui-studio-fit waited for requests a navigation had cut

## Tried and dropped
- (none)
