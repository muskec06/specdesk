# Phase 44 — handoff notes

### 01-said-to-whoever-types — done (90607b8)
- What exists: `stepOf` (core/src/data/data-record.ts: a step by its label, DA007 with the steps), `forTerminal` and `rolesOf` (cli/src/notice-words.ts), `countLost` (core/src/migrate/empty.ts), `skippedHint` (cli/src/data.ts).
- For the next step: words for one without a page go through `forTerminal`.
- Run: `npx vitest run --project node packages/cli/src/by-hand.test.ts`
