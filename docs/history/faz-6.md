# Phase 6 — history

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
| [06-eval-tasks](steps/faz-6/06-eval-tasks.md) | done | 46df5a7 |
| [07-eval-baseline](steps/faz-6/07-eval-baseline.md) | done | 387cd60 |
| [08-faz-7-plani](steps/faz-6/08-faz-7-plani.md) | done | 97c793d |

Old handoff notes moved out of STATUS.md.

### 01-mcp-read — done (9753e44)
- Has: packages/cli/src/mcp.ts (createMcpServer(opts, run, version), parseMcpArgs, objectsText, mcpCommand); `specdesk mcp <dir> [--pglite --user]`; dependency @modelcontextprotocol/sdk 1.32 (all deps MIT/ISC/BSD)
- Next step uses: `server.registerTool(name, {description, inputSchema: {zod}}, cb)` in createMcpServer; `text(CliResult)` turns CLI results into tool results; tests via InMemoryTransport + Client (mcp.test.ts)
- Measured: tools/list 1617 bytes
- Run: npx vitest run --project node packages/cli/src/mcp.test.ts
- Decision: D-082
- Open: none

### 02a-mcp-spec-write — done (0dcf478)
- Has: packages/cli/src/mcp-write.ts (registerWriteTools, appFile, patchYaml, hookSyntax); index.ts `checkDir(dir, {json, all, overrides})`; spec `loadSpecDir(dir, overrides)`; code HK002; cli deps typescript + yaml
- Next step uses: register more tools in createMcpServer (mcp.ts) next to registerWriteTools; `checkDir` for check text; tests copy examples/purchasing to a temp dir (mcp-write.test.ts)
- Measured: tools/list 2875 bytes (budget 3000: 02b must shorten descriptions or raise it, D-081)
- Run: npx vitest run --project node packages/cli/src/mcp
- Decision: D-083
- Open: none

### 02b-mcp-data — done (c544066)
- Has: packages/cli/src/mcp-data.ts (registerDataTools, DEV_USER, recordText); mcp flags --user optional, --allow-apply; core `loadHooks(dir, model, {fresh})` re-imports changed hook files
- Next step uses: MCP tools spec_write/spec_patch/hook_write/db_apply/data for scaffold tools; createMcpServer(opts, run, version) to register `scaffold_*`
- Measured: tools/list 4098 bytes for 11 tools
- Run: npx vitest run --project node packages/cli/src/mcp
- Decision: D-084 (dev user, budget 4.5 KB; D-081 budget changed)
- Open: tests copying the example must skip hooks/tsconfig.json (extends a repo path; Vite fails on it)

### 03a-scaffold-cli — done (85c0dc7)
- Has: packages/cli/src/scaffold.ts (scaffoldCommand, parseFields, objectYaml, viewsYaml, addToMenu, SCAFFOLD_USAGE); goldens packages/cli/fixtures/scaffold; code SC001
- Next step uses: `parseFields`/`objectYaml` and yaml Document edits (like addToMenu) for hook/workflow scaffolds; MCP registration in mcp.ts
- Run: npx vitest run --project node packages/cli/src/scaffold.test.ts (UPDATE_GOLDEN=1 to refresh)
- Decision: D-085; interim report docs/reports/2026-12-13-faz-6-ara.md
- Open: none

### 03b-scaffold-mcp — done (95b2953)
- Has: scaffold.ts `scaffold hook|workflow` (hookStub, scaffoldHook, scaffoldWorkflow); MCP tool `scaffold` (12 tools, tools/list 4481 bytes of 4.5 KB); goldens objects/order-after-logic.yaml, hooks/order.ts.txt
- Next step uses: the full command/tool list (USAGE in cli/src/index.ts, tool names in mcp.test.ts) for llms.txt; CODES in spec/src/codes.ts for explain coverage
- Run: npx vitest run --project node packages/cli/src/scaffold.test.ts packages/cli/src/mcp
- Decision: D-086
- Open: tools/list is at the 4.5 KB budget; a new tool needs shorter descriptions or a new budget

### 04-agent-guide — done (b61053f)
- Has: packages/cli/llms.txt (2.9 KB; docs/llms.txt copy), cli `guide()` + `specdesk guide`, MCP instructions + prompt `guide`; cli `allCodes()` (112 codes from spec, core, server tables + UI001); core PLATFORM_CODES; guide.test.ts (size, names, code coverage)
- Next step uses: `createMcpServer({dir, pglite}, run, version)` + InMemoryTransport for the eval harness's tool surface; `guide()` as the agent's starting context
- Run: npx vitest run --project node packages/cli/src/guide.test.ts
- Decision: D-087
- Open: edit packages/cli/llms.txt, then copy it to docs/llms.txt (test fails otherwise)

### 07-eval-baseline — done (387cd60)
- Has: packages/evals/src/agent-cli.ts (prepare/tools/call/score shell bridge); packages/evals/results/ (JSONL + README table)
- Baseline (Sonnet subagents): round 1 7/8, 90 calls, 36 tool errors; after fixes 8/8, 67 calls, 12 errors, median 7.3k tokens
- Fixes: spec_patch `list.-` append + change log; object delete drops view/menu; sample links meet filters; VW007 multi-key message
- Next step uses: packages/evals/results/README.md numbers for the phase report
- Run: node packages/evals/dist/agent-cli.js prepare <task> <wd>, then call/score
- Decision: D-090 (internal Sonnet now, OpenRouter via modelAdapter later)
- Open: 1 run per task (not 3); DECISIONS.md is over 60 lines (archive in 08)

### 06-eval-tasks — done (46df5a7)
- Has: packages/evals/tasks (8 tasks + replays: add-field, filter-view, dashboard-kpi, hook-rule, first-object, computed-total, workflow-notify, workshop-app); TaskResult.byTool/errors; cli toolText (relative paths), spec_write delete, render sample fallback, scaffold app currency
- Measured (replay, one-pass estimate): 1.8k–2.3k tokens per task, 2–10 calls; tool output 0.2–1.3 KB per task; fixed context guide 3.1 KB + tools/list 4.5 KB
- Next step uses: `modelAdapter(client: ModelClient)` + `runTask(task, adapter, {repoRoot})`; needs a provider (user decision)
- Run: pnpm -s evals
- Decision: D-089
- Open: faz-6/07 blocked on the user's model provider/budget decision

### 05-eval-harness — done (16d7d1f)
- Has: packages/evals (task.ts parseTask/loadTasks, harness.ts runTask/formatResults/LimitReached, replay.ts replayAdapter, model.ts modelAdapter/ModelClient, main.ts); tasks add-field, first-object (+ .replay.yaml); `pnpm evals`
- Next step uses: add tasks as packages/evals/tasks/<name>.yaml + .replay.yaml; harness.test.ts runs every task with its replay in CI; TaskResult.outputBytes for noisy outputs
- Measured: add-field ~1974 tokens / 4 calls, first-object ~1780 tokens / 2 calls (replay, one-pass estimate)
- Run: pnpm -s evals (or npx vitest run --project node packages/evals)
- Decision: D-088
- Open: replay token numbers are a lower bound (no re-reading per turn); real numbers need faz-6/07

### 08-faz-7-plani — done (97c793d)
- Has: docs/steps/faz-7/01..10; Phase 6 table and notes in docs/history/faz-6.md; report docs/reports/2026-12-13-faz-6-faz-sonu.md
- Next step uses: cli `patchYaml`, `appFile`, `checkDir` (packages/cli/src/mcp-write.ts, index.ts) for the studio API; server app in packages/server/src/app.ts
- Run: pnpm -s test
- Decision: studio is opt-in (`serve --studio`, admin only) and writes through the same YAML patcher as MCP
- Open: OpenRouter baseline (user decides when, which models, what budget)
