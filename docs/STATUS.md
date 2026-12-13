# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-7/01-studio-api
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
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
| [01-studio-api](steps/faz-7/01-studio-api.md) | pending | |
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

### 08-faz-7-plani — done (see git log)
- Has: docs/steps/faz-7/01..10; Phase 6 table and notes in docs/history/faz-6.md; report docs/reports/2026-12-13-faz-6-faz-sonu.md
- Next step uses: cli `patchYaml`, `appFile`, `checkDir` (packages/cli/src/mcp-write.ts, index.ts) for the studio API; server app in packages/server/src/app.ts
- Run: pnpm -s test
- Decision: studio is opt-in (`serve --studio`, admin only) and writes through the same YAML patcher as MCP
- Open: OpenRouter baseline (user decides when, which models, what budget)

## Tried and dropped
- (none)
