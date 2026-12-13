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
