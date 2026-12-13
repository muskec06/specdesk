# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-7/02-studio-shell
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 6 phase end](reports/2026-12-13-faz-6-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6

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
| 7 | Low-code studio | active |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 7 — Low-code studio

| Step | Status | Commit |
| --- | --- | --- |
| [01-studio-api](steps/faz-7/01-studio-api.md) | done | c77c94b |
| [02-studio-shell](steps/faz-7/02-studio-shell.md) | pending | |
| [03-object-editor](steps/faz-7/03-object-editor.md) | pending | |
| [04-view-editor](steps/faz-7/04-view-editor.md) | pending | |
| [05-apply-changes](steps/faz-7/05-apply-changes.md) | pending | |
| [06-roles-and-workflow](steps/faz-7/06-roles-and-workflow.md) | pending | |
| [07-pages-and-menu](steps/faz-7/07-pages-and-menu.md) | pending | |
| [08-yaml-source-and-sync](steps/faz-7/08-yaml-source-and-sync.md) | pending | |
| [09-studio-e2e](steps/faz-7/09-studio-e2e.md) | pending | |
| [10-faz-8-plani](steps/faz-7/10-faz-8-plani.md) | pending | |

## Latest handoff notes

### 01-studio-api — done (c77c94b)
- Has: packages/server/src/studio.ts (studioRoutes, StudioBackend, StudioError, ST001–ST004); packages/cli/src/studio.ts (createStudioBackend, tagOf); serve --studio [--studio-role]
- Next step uses: GET /api/v1/_studio/files|file?path=|check, POST patch {path, ops, dry_run, base}, PUT file {path, yaml, dry_run, base} → {ok, written, tag, changes, diagnostics[{file,line,code,message,hint}]}
- Run: npx vitest run --project node packages/cli/src/studio.test.ts
- Decision: D-092 (backend injected into the server; content tags; role flag)
- Open: model reload after writes moved to 05; deleting files not in the studio API yet

### 08-faz-7-plani — done (97c793d)
- Has: docs/steps/faz-7/01..10; Phase 6 table and notes in docs/history/faz-6.md; report docs/reports/2026-12-13-faz-6-faz-sonu.md
- Next step uses: cli `patchYaml`, `appFile`, `checkDir` (packages/cli/src/mcp-write.ts, index.ts) for the studio API; server app in packages/server/src/app.ts
- Run: pnpm -s test
- Decision: studio is opt-in (`serve --studio`, admin only) and writes through the same YAML patcher as MCP
- Open: OpenRouter baseline (user decides when, which models, what budget)

## Tried and dropped
- (none)
