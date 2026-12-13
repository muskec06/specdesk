# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-6/03b-scaffold-mcp
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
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
| [03b-scaffold-mcp](steps/faz-6/03b-scaffold-mcp.md) | pending | |
| [04-agent-guide](steps/faz-6/04-agent-guide.md) | pending | |
| [05-eval-harness](steps/faz-6/05-eval-harness.md) | pending | |
| [06-eval-tasks](steps/faz-6/06-eval-tasks.md) | pending | |
| [07-eval-baseline](steps/faz-6/07-eval-baseline.md) | pending (needs user decision: model provider + budget) | |
| [08-faz-7-plani](steps/faz-6/08-faz-7-plani.md) | pending | |

## Latest handoff notes

### 03a-scaffold-cli — done (85c0dc7)
- Has: packages/cli/src/scaffold.ts (scaffoldCommand, parseFields, objectYaml, viewsYaml, addToMenu, SCAFFOLD_USAGE); goldens packages/cli/fixtures/scaffold; code SC001
- Next step uses: `parseFields`/`objectYaml` and yaml Document edits (like addToMenu) for hook/workflow scaffolds; MCP registration in mcp.ts
- Run: npx vitest run --project node packages/cli/src/scaffold.test.ts (UPDATE_GOLDEN=1 to refresh)
- Decision: D-085; interim report docs/reports/2026-12-13-faz-6-ara.md
- Open: none

### 02b-mcp-data — done (c544066)
- Has: packages/cli/src/mcp-data.ts (registerDataTools, DEV_USER, recordText); mcp flags --user optional, --allow-apply; core `loadHooks(dir, model, {fresh})` re-imports changed hook files
- Next step uses: MCP tools spec_write/spec_patch/hook_write/db_apply/data for scaffold tools; createMcpServer(opts, run, version) to register `scaffold_*`
- Measured: tools/list 4098 bytes for 11 tools
- Run: npx vitest run --project node packages/cli/src/mcp
- Decision: D-084 (dev user, budget 4.5 KB; D-081 budget changed)
- Open: tests copying the example must skip hooks/tsconfig.json (extends a repo path; Vite fails on it)

### 02a-mcp-spec-write — done (0dcf478)
- Has: packages/cli/src/mcp-write.ts (registerWriteTools, appFile, patchYaml, hookSyntax); index.ts `checkDir(dir, {json, all, overrides})`; spec `loadSpecDir(dir, overrides)`; code HK002; cli deps typescript + yaml
- Next step uses: register more tools in createMcpServer (mcp.ts) next to registerWriteTools; `checkDir` for check text; tests copy examples/purchasing to a temp dir (mcp-write.test.ts)
- Measured: tools/list 2875 bytes (budget 3000: 02b must shorten descriptions or raise it, D-081)
- Run: npx vitest run --project node packages/cli/src/mcp
- Decision: D-083
- Open: none

## Tried and dropped
- (none)
