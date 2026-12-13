# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-6/06-eval-tasks
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 6 interim](reports/2026-12-13-faz-6-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | active |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 6 — Agent tooling

| Step | Status | Commit |
| --- | --- | --- |
| [01-mcp-read](steps/faz-6/01-mcp-read.md) | done | 9753e44 |
| [02a-mcp-spec-write](steps/faz-6/02a-mcp-spec-write.md) | done | 0dcf478 |
| [02b-mcp-data](steps/faz-6/02b-mcp-data.md) | done | c544066 |
| [03a-scaffold-cli](steps/faz-6/03a-scaffold-cli.md) | done | 85c0dc7 |
| [03b-scaffold-mcp](steps/faz-6/03b-scaffold-mcp.md) | done | 95b2953 |
| [04-agent-guide](steps/faz-6/04-agent-guide.md) | done | b61053f |
| [05-eval-harness](steps/faz-6/05-eval-harness.md) | done | 16d7d1f |
| [06-eval-tasks](steps/faz-6/06-eval-tasks.md) | pending | |
| [07-eval-baseline](steps/faz-6/07-eval-baseline.md) | pending (needs user decision: model provider + budget) | |
| [08-faz-7-plani](steps/faz-6/08-faz-7-plani.md) | pending | |

## Latest handoff notes

### 05-eval-harness — done (16d7d1f)
- Has: packages/evals (task.ts parseTask/loadTasks, harness.ts runTask/formatResults/LimitReached, replay.ts replayAdapter, model.ts modelAdapter/ModelClient, main.ts); tasks add-field, first-object (+ .replay.yaml); `pnpm evals`
- Next step uses: add tasks as packages/evals/tasks/<name>.yaml + .replay.yaml; harness.test.ts runs every task with its replay in CI; TaskResult.outputBytes for noisy outputs
- Measured: add-field ~1974 tokens / 4 calls, first-object ~1780 tokens / 2 calls (replay, one-pass estimate)
- Run: pnpm -s evals (or npx vitest run --project node packages/evals)
- Decision: D-088
- Open: replay token numbers are a lower bound (no re-reading per turn); real numbers need faz-6/07

### 04-agent-guide — done (b61053f)
- Has: packages/cli/llms.txt (2.9 KB; docs/llms.txt copy), cli `guide()` + `specdesk guide`, MCP instructions + prompt `guide`; cli `allCodes()` (112 codes from spec, core, server tables + UI001); core PLATFORM_CODES; guide.test.ts (size, names, code coverage)
- Next step uses: `createMcpServer({dir, pglite}, run, version)` + InMemoryTransport for the eval harness's tool surface; `guide()` as the agent's starting context
- Run: npx vitest run --project node packages/cli/src/guide.test.ts
- Decision: D-087
- Open: edit packages/cli/llms.txt, then copy it to docs/llms.txt (test fails otherwise)

### 03b-scaffold-mcp — done (95b2953)
- Has: scaffold.ts `scaffold hook|workflow` (hookStub, scaffoldHook, scaffoldWorkflow); MCP tool `scaffold` (12 tools, tools/list 4481 bytes of 4.5 KB); goldens objects/order-after-logic.yaml, hooks/order.ts.txt
- Next step uses: the full command/tool list (USAGE in cli/src/index.ts, tool names in mcp.test.ts) for llms.txt; CODES in spec/src/codes.ts for explain coverage
- Run: npx vitest run --project node packages/cli/src/scaffold.test.ts packages/cli/src/mcp
- Decision: D-086
- Open: tools/list is at the 4.5 KB budget; a new tool needs shorter descriptions or a new budget

## Tried and dropped
- (none)
