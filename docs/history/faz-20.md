# Phase 20 — People and daily use (history)

## Handoff notes

### faz-20/01-order-and-leftovers — done (7167613)

- Has: `optionRank` (core data/records.ts; lists and groups), report sort by option place (data/report.ts), `sort` on `list` blocks, ui `SortEditor` (app/sort-editor.tsx, also for record blocks), `sortKeys`/`sortText` (model/view-editor.ts), `{n|one|more}` in i18n texts, eval `score` on a copy of the app
- Next step uses: for 02a the platform service (packages/core/src/platform/service.ts: `createUser`, `addMember`), the integrations screen and its role as the pattern, the outbox for mail
- Run: `npx vitest run packages/core/src/data/query.test.ts packages/core/src/data/report.test.ts`
- Decision: D-214 (no index: about 17 ms more at 100k rows)
- Open: CLI and import messages still say "1 row(s)"; the nightly bench has a new case "sort by status"
