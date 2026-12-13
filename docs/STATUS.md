# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-6/02b-mcp-data
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 5 phase end](reports/2026-12-13-faz-5-faz-sonu.md)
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
| [02b-mcp-data](steps/faz-6/02b-mcp-data.md) | pending | |
| [03-scaffold](steps/faz-6/03-scaffold.md) | pending | |
| [04-agent-guide](steps/faz-6/04-agent-guide.md) | pending | |
| [05-eval-harness](steps/faz-6/05-eval-harness.md) | pending | |
| [06-eval-tasks](steps/faz-6/06-eval-tasks.md) | pending | |
| [07-eval-baseline](steps/faz-6/07-eval-baseline.md) | pending (needs user decision: model provider + budget) | |
| [08-faz-7-plani](steps/faz-6/08-faz-7-plani.md) | pending | |

## Latest handoff notes

### 02a-mcp-spec-write — done (0dcf478)
- Has: packages/cli/src/mcp-write.ts (registerWriteTools, appFile, patchYaml, hookSyntax); index.ts `checkDir(dir, {json, all, overrides})`; spec `loadSpecDir(dir, overrides)`; code HK002; cli deps typescript + yaml
- Next step uses: register more tools in createMcpServer (mcp.ts) next to registerWriteTools; `checkDir` for check text; tests copy examples/purchasing to a temp dir (mcp-write.test.ts)
- Measured: tools/list 2875 bytes (budget 3000: 02b must shorten descriptions or raise it, D-081)
- Run: npx vitest run --project node packages/cli/src/mcp
- Decision: D-083
- Open: none

### 01-mcp-read — done (9753e44)
- Has: packages/cli/src/mcp.ts (createMcpServer(opts, run, version), parseMcpArgs, objectsText, mcpCommand); `specdesk mcp <dir> [--pglite --user]`; dependency @modelcontextprotocol/sdk 1.32 (all deps MIT/ISC/BSD)
- Next step uses: `server.registerTool(name, {description, inputSchema: {zod}}, cb)` in createMcpServer; `text(CliResult)` turns CLI results into tool results; tests via InMemoryTransport + Client (mcp.test.ts)
- Measured: tools/list 1617 bytes
- Run: npx vitest run --project node packages/cli/src/mcp.test.ts
- Decision: D-082
- Open: none

### 10-faz-6-plani — done (3807e2a)
- Has: docs/steps/faz-6/01..08; D-080 (eval harness), D-081 (MCP over stdio); phase report docs/reports/2026-12-13-faz-5-faz-sonu.md; Phase 5 table + notes in docs/history/faz-5.md
- Next step uses: CLI functions behind `schema`, `check`, `render --text` (packages/cli/src) to wrap as MCP tools
- Run: pnpm -s specdesk check examples/purchasing
- Decision: D-080, D-081; faz-6/07 (model baseline) is blocked until the user picks a model provider and budget
- Open: email sender, missed job runs, job run UI (later phases)

## Tried and dropped
- (none)
