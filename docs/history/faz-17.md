# Phase 17 — history

Older handoff notes of Phase 17 (moved from STATUS.md).

### faz-17/01-proposal-checks — done (1051978)
- Has: core validate.ts `checkInput(def, values, mode)` (DA002 with a guess and the field names, then DVxxx), called by `propose`; spec `LIST_PARAMS` → SD032 on object fields; MCP `data` proposals now notify deciders (they did not before)
- Next step uses: packages/evals/builds/inventory.yaml as the brief format, packages/evals/results/README.md; Sonnet subagent through the MCP tools only
- Run: `npx vitest run packages/core/src/data/proposals.test.ts`
- Decision: D-193 (spec checks at propose time; q/sort/limit/offset are not field names)
