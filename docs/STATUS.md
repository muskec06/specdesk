# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-12/05c
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-18-faz-12-ara-2.md](reports/2026-12-18-faz-12-ara-2.md)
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
| [03c-record-block](steps/faz-12/03c-record-block.md) | done | 223110f |
| [04a-component-blocks](steps/faz-12/04a-component-blocks.md) | done | 048f0eb |
| [04b-component-widgets](steps/faz-12/04b-component-widgets.md) | done | ace1c44 |
| [04c-component-build](steps/faz-12/04c-component-build.md) | done | 851431e |
| [05a-visual-checks](steps/faz-12/05a-visual-checks.md) | done | ca0246d |
| [05b-visual-checklist](steps/faz-12/05b-visual-checklist.md) | done | 65fade6 |
| [05c-chart-polish](steps/faz-12/05c-chart-polish.md) | pending | |
| [06-phase-12-e2e-and-plan](steps/faz-12/06-phase-12-e2e-and-plan.md) | pending | |

Phase 13 — Production hardening is planned in steps/faz-13 (OIDC, scheduled backups,
metrics, several processes, upgrade path); it needs the OIDC and backup-target answers.

## Latest handoff notes

### faz-12/05b-visual-checklist — done (65fade6)
- Has: docs/design-checklist.md (10 items, per-screen result); tokens.css motion classes sd-fade-in/sd-pop-in/sd-slide-in (reduced-motion off); phone fixes in list.tsx, shell.tsx, dashboard.tsx, report.tsx, table-editor.tsx; ui-visual.mjs page-overflow check
- Next step uses: node scripts/ui-visual.mjs --only report|dashboard for chart screenshots; before set of 05a is the nightly artifact
- Run: pnpm -s --filter @specdesk/ui build:app && node scripts/ui-visual.mjs
- Decision: D-155
- Open: month calendar events cut on phone; example logo text unreadable on dark sidebar; chart label size (05c)

### faz-12/05a-visual-checks — done (ca0246d)
- Has: scripts/ui-visual.mjs (demo server, 10 screens x light/dark x 1280/390, axe-core, visual-out/summary.md, --only <screen>), nightly job ui-visual; spec theme.ts onSoft (accent passes on its soft tint); calendar cells use an sr-only date
- Next step uses: node scripts/ui-visual.mjs after build:app; screenshots in visual-out/ (before set)
- Run: pnpm -s --filter @specdesk/ui build:app && node scripts/ui-visual.mjs --only form
- Decision: D-154 (axe-core MPL-2.0, dev only)
- Open (05b): phone top bar crowded, child table cells truncate on phone; minor axe empty-table-header on report/pivot first column

### faz-12/04c-component-build — done (851431e)
- Has: cli component-build.ts (buildComponents, serveComponents: Vite lib build, shared-module shims), server option componentsDir at /_app-components/, ui app/component-bundle.ts (shareModules in main.tsx, loadComponentBundle before first render), scaffold component [--widget], docs/site/components.md
- Next step uses: theme tokens in views (bg-accent, rounded-sd...); e2e-ui.mjs checks the order_steps view
- Run: pnpm specdesk scaffold component <app> <name> && pnpm specdesk serve <app> --demo
- Decision: D-153
- Open: studio reload does not rebuild the bundle (restart serve); musl build of the image is checked only by the nightly e2e

## Tried and dropped
- (none)
