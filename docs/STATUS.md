# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-status-strip
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-28-faz-31-faz-sonu.md](reports/2026-12-28-faz-31-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31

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
| 32 | At a glance | active |

## Phase 32 — At a glance

| Step | Status | Commit |
| --- | --- | --- |
| [01-status-strip](steps/faz-32/01-status-strip.md) | pending | |
| [02-records-as-cards](steps/faz-32/02-records-as-cards.md) | pending | |
| [03-needs-attention](steps/faz-32/03-needs-attention.md) | pending | |
| [04-four-eyes](steps/faz-32/04-four-eyes.md) | pending | |
| [05-labels-on-paper](steps/faz-32/05-labels-on-paper.md) | pending | |
| [06a-heat-map](steps/faz-32/06a-heat-map.md) | pending | |
| [06b-funnel-and-scatter](steps/faz-32/06b-funnel-and-scatter.md) | pending | |
| [07-components-that-edit](steps/faz-32/07-components-that-edit.md) | pending | |
| [08-history-that-shows-tampering](steps/faz-32/08-history-that-shows-tampering.md) | pending | |
| [09-when-things-break](steps/faz-32/09-when-things-break.md) | pending | |
| [10-phase-32-close](steps/faz-32/10-phase-32-close.md) | pending | |

## Latest handoff notes

### faz-31/09 — done (01f2474)

- What: eval task `strict-stock` with replay and two runs, acceptance run "moving in" (evals/results/README.md); `--help` for every command (`HELP` in cli index.ts); fixes of the review: `unseen` in records.ts (DA014, DA016), `unique` in field-access.ts, `MEASURES` in aggregate.ts, `flow` in scaffold-sheet.ts, watches in erase.ts.
- For the next step: 32/01 needs room first: start bundle 231.7 of 232 KB, studio 99.8 of 100; schema texts 5748 of 5760 and 4436 of 4440. `table.*`, `file.*`, `filter.*` in `i18n.ts` are used by few files and can move out.
- Run: `npx vitest run packages/server/src/hidden-names.test.ts packages/evals -t "hidden|strict"`
- Decision: D-313 (what a refusal may name), D-314 (phase 32, steps in docs/steps/faz-32).
- Open: no `statement_timeout` for questions of the API; `MG013` shows two record numbers of any organisation; `agent-cli score` stops with a stack when a run never applied the database.

### faz-31/08 — done (6fcdb4f)

- What: `ui/src/model/code128.ts`, `codes.ts` (`recordCode`, `codeShape`, `codeSize`), `app/code-picture.tsx`, `app/code-choice.tsx` (studio), `spec/src/code-check.ts` (SD061, VW021); codes in `node/pdf.ts`; Enter of a scanner in `app/palette.tsx`; `scripts/ui-codes.mjs` (nightly) prints a label and reads it with ZXing.
- For the next step: view models carry a code as `drawn` (`.code` is that of an error); schema texts are at 5748 of 5760 and 4436 of 4440; start bundle 231.7 of 232 KB, studio 99.8 of 100.
- Run: `npx vitest run packages/ui/src/model/codes.test.ts packages/spec/src/code-check.test.ts && node scripts/ui-codes.mjs`
- Decision: D-312
- Open: no paper sizes for labels and no sheet of many labels; ZXing's own search misses about one QR code in ten at one size (its own codes too), so the check tries five sizes; not tried with a real phone or printer.

### faz-31/07b — done (28678ce)

- What: `core/src/data/open-watches.ts` (`createOpenWatches`: `list`, `mine`, `silence`), `spec/src/watch-access.ts` (`watchBlocked`), `GET /_watches`, `PUT|DELETE /_watches/:id/silence`, `watches` in `GET /_work`; `ui/src/model/watch-texts.ts` (`watchModels`), `app/watches.tsx` (My work, report), `app/watch-editor.tsx`. Platform schema 33.
- For the next step: texts used only by screens loaded later belong in `i18n-more.ts`; those of comments, assignments, bulk edit and sending moved there, so the start bundle has 0.6 KB again (231.4 of 232). Studio 99.5 of 100.
- Run: `npx vitest run packages/server/src/watches.test.ts packages/cli/src/watches.test.ts packages/ui/src/app/watches.test.tsx`
- Decision: D-311
- Open: the value listed is that of the last look, up to ten minutes old; a silence is for one row, not a whole report

## Tried and dropped
- (none)
