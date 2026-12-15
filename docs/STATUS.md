# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-9/05a
**Report counter:** 5 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-15-faz-9-ara.md](reports/2026-12-15-faz-9-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8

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
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | active |

## Phase 9 — Productization (Docker, docs, demo, packages)

| Step | Status | Commit |
| --- | --- | --- |
| [01-docker-image](steps/faz-9/01-docker-image.md) | done | 74967a9 |
| [02-production-config](steps/faz-9/02-production-config.md) | done | 1f8b5c1 |
| [03-backup-and-upgrade](steps/faz-9/03-backup-and-upgrade.md) | done | 713b291 |
| [04a-docs-site](steps/faz-9/04a-docs-site.md) | done | b6eef02 |
| [04b-docs-reference](steps/faz-9/04b-docs-reference.md) | done | 0fea1d5 |
| [05a-demo-mode](steps/faz-9/05a-demo-mode.md) | pending | |
| [05b-demo-ui-and-recipe](steps/faz-9/05b-demo-ui-and-recipe.md) | pending | |
| [06a-app-packages](steps/faz-9/06a-app-packages.md) | pending | |
| [06b-package-cli](steps/faz-9/06b-package-cli.md) | pending | |
| [07-performance](steps/faz-9/07-performance.md) | pending | |
| [08-phase-9-e2e](steps/faz-9/08-phase-9-e2e.md) | pending | |
| [09-release-and-hosting](steps/faz-9/09-release-and-hosting.md) | pending | |

## Latest handoff notes

### 04b-docs-reference — done (0fea1d5)
- Has: cli/src/reference.ts (referencePages: spec, codes, cli, mcp, api, hooks) + reference.test.ts (golden); docs/site/reference-*.md; docs builder: nav groups, searchIndex → search.json, llmsFull → llms-full.txt; exported USAGE, I18N_USAGE, JOBS_USAGE, PRINT_USAGE
- Next step uses: pnpm docs:build output (docs-dist/) for the demo's help links; the example app and docker-compose for the live demo
- Run: UPDATE_GOLDEN=1 npx vitest run packages/cli/src/reference.test.ts ; pnpm docs:build
- Decision: D-122 (generated pages committed, golden test).
- Open: /_health is not in the OpenAPI document; the site has no search box yet (search.json only).

### 04a-docs-site — done (b6eef02)
- Has: packages/docs (buildSite, readPages, checkLinks, renderMarkdown, slug, DOCS_CODES DC001-004; main.ts), docs/site/{index,install,first-app,concepts,deploy}.md + nav.yaml; `pnpm docs:build` → docs-dist/; CI artifact docs-site
- Next step uses: buildSite(src, out) over a folder of pages; generated pages can be written to a temp folder with nav.yaml; cli depends on @specdesk/docs (not the other way)
- Run: pnpm docs:build
- Decision: D-121 (own builder over marked; markdown copies for agents).
- Open: docs/deploy.md moved to docs/site/deploy.md; repository URL placeholder in install.md until 9/09.

### 03-backup-and-upgrade — done (713b291)
- Has: core/src/backup (backupDb, restoreDb, readBackupHeader, BACKUP_CODES BK001-005); platform/schema.ts (PLATFORM_SCHEMA_VERSION=2, sd_core.meta, checkPlatformSchema, NewerDatabaseError PL010); FileStore.list(); admin backup/restore; fixture packages/core/fixtures/platform-v1.sql
- Next step uses: docs/deploy.md (settings, operations, backup) as source for the docs site
- Run: npx vitest run packages/core/src/backup ; scripts/docker-check.sh
- Decision: D-120 (own JSON-lines format, restore only into an empty database).
- Open: backups hold all rows in memory (fine for small apps; stream per table later); self-referencing rows in one table restore in dump order.

## Tried and dropped
- (none)
