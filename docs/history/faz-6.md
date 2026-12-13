# Phase 6 — history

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
