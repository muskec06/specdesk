# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-12/03c
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-18-faz-12-ara.md](reports/2026-12-18-faz-12-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11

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
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | active |
| 13 | Production hardening | planned |

## Phase 12 — UI flexibility

| Step | Status | Commit |
| --- | --- | --- |
| [01-app-theme](steps/faz-12/01-app-theme.md) | done | c4d3e49 |
| [02a-page-layout](steps/faz-12/02a-page-layout.md) | done | 4b16bb9 |
| [02b-page-layout-studio](steps/faz-12/02b-page-layout-studio.md) | done | cdec689 |
| [03a-data-blocks](steps/faz-12/03a-data-blocks.md) | done | b3078cc |
| [03b-image-gallery-blocks](steps/faz-12/03b-image-gallery-blocks.md) | done | 0108449 |
| [03c-record-block](steps/faz-12/03c-record-block.md) | pending | |
| [04-custom-components](steps/faz-12/04-custom-components.md) | pending | |
| [05-visual-polish](steps/faz-12/05-visual-polish.md) | pending | |
| [06-phase-12-e2e-and-plan](steps/faz-12/06-phase-12-e2e-and-plan.md) | pending | |

Phase 13 — Production hardening is planned in steps/faz-13 (OIDC, scheduled backups,
metrics, several processes, upgrade path); it needs the OIDC and backup-target answers.

## Latest handoff notes

### faz-12/03b-image-gallery-blocks — done (0108449)
- Has: spec views.ts (image/gallery schemas, pictureBlock, checkTo; VW015), ui model/dashboard.ts (Picture, ImageModel, GalleryModel, pictures()), dashboard.tsx Figure, text render `alt [file]`, studio settings (images one per line, imageOps); purchasing page `catalog` + assets/catalog/*.svg
- Next step uses: BLOCK_KINDS/BLOCK_SETTINGS/newBlock in model/page-editor.ts; addBlockOps(..., container, field); loadDashboard one() dispatch for blocks without a required object
- Run: pnpm specdesk render --text examples/purchasing /p/catalog
- Decision: D-149 (one picture source per block; record pictures read 50 rows, keep those with a file)
- Open: demo seed has no item photos, so the record gallery is empty in the golden (UI test covers it)

### faz-12/03a-data-blocks — done (b3078cc)
- Has: spec views.ts (timeline/progress/compare schemas, dataBlock), ui model/dashboard.ts (timeline(), progress(), compare(), periodRange), dashboard.tsx components, text render, studio settings; purchasing page `activity`
- Next step uses: BLOCK_KINDS/INNER_KINDS + BLOCK_SETTINGS in model/page-editor.ts; Cell/DashboardModel in model/dashboard.ts; checkBlock in views.ts
- Run: pnpm specdesk render --text examples/purchasing /p/activity
- Decision: D-148 (compare period on the block; progress tone thresholds)
- Open: timeline text form prints no record links (ids differ per run)

### faz-12/02b-page-layout-studio — done (cdec689)
- Has: ui model/page-editor.ts (BlockRow.path/siblings/children/tabs, TabRow, pageOps, tabOps, removeRowOps, moveRowOps, INNER_KINDS, PAGE_SETTINGS), app/page-editor.tsx (PageSettings, BlockList, AddBlock, TabsEditor); cli golden fixtures/studio/app-layout.yaml
- Next step uses: addBlockOps(page, kind, object, lang, container) for new block kinds of 03; BLOCK_SETTINGS per kind
- Run: pnpm specdesk render --text examples/purchasing /studio/page/overview
- Open: removeBlockOps/moveBlockOps kept for the cli/agents (top level only)

## Tried and dropped
- (none)
