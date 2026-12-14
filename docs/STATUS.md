# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-9/01
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-14 Phase 8 phase end](reports/2026-12-14-faz-8-faz-sonu.md)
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
| [01-docker-image](steps/faz-9/01-docker-image.md) | pending | |
| [02-production-config](steps/faz-9/02-production-config.md) | pending | |
| [03-backup-and-upgrade](steps/faz-9/03-backup-and-upgrade.md) | pending | |
| [04a-docs-site](steps/faz-9/04a-docs-site.md) | pending | |
| [04b-docs-reference](steps/faz-9/04b-docs-reference.md) | pending | |
| [05-live-demo](steps/faz-9/05-live-demo.md) | pending | |
| [06a-app-packages](steps/faz-9/06a-app-packages.md) | pending | |
| [06b-package-cli](steps/faz-9/06b-package-cli.md) | pending | |
| [07-performance](steps/faz-9/07-performance.md) | pending | |
| [08-phase-9-e2e](steps/faz-9/08-phase-9-e2e.md) | pending | |
| [09-release-and-hosting](steps/faz-9/09-release-and-hosting.md) | pending | |

## Latest handoff notes

### 11-faz-9-plani — done (pending-hash)
- Has: docs/steps/faz-9/01..09 (Docker, production settings, backup, docs site + reference, demo, app packages + CLI, performance, e2e, release and hosting questions); Phase 8 table and notes in docs/history/faz-8.md; report docs/reports/2026-12-14-faz-8-faz-sonu.md
- Next step uses: `specdesk serve` (cli/src/serve.ts) and the built UI (packages/ui/dist-app) for the image
- Run: python3 scripts/progress.py
- Open: outside services and the license are asked in 9/09; nothing is published before

### 10-phase-8-e2e — done (40a127e)
- Has: ui-smoke step "imported a CSV" (smoke-out/14-import.png); evals tasks add-report, import-rows (+ replays); llms.txt "Files, reports, print, import".
- Next step uses: docs/PROJECT.md phase 9 definition for the phase-9 plan.
- Run: pnpm -s smoke:ui ; npx vitest run --project node packages/evals/src/harness.test.ts
- Decision: D-117. Nightly dispatched on 40a127e: green.
- Open: llms.txt is at 3.9 KB of its 4 KB budget.

### 09b-ui-i18n — done (5e1fc3b)
- Has: platform userLang/setUserLang, PATCH /_auth/me {lang}, Me.lang, AppSource.setLang; i18n appLangs/LANG_NAMES, AppState.langs; object-editor labelText/labelOps (labelMissing, labelFallback), studio check warnings list (StudioCheck.warnings).
- Next step uses: the phase-8 e2e can switch language through the shell button (saved on the user).
- Run: npx vitest run --project ui packages/ui/src/app/app.test.tsx
- Decision: D-116.
- Open: view/page/menu editors do not show missing-language markers yet; formats already follow the language (Intl via LOCALES).

## Tried and dropped
- (none)
