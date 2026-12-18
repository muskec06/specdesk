# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-12/05a
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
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
| [05a-visual-checks](steps/faz-12/05a-visual-checks.md) | pending | |
| [05b-visual-checklist](steps/faz-12/05b-visual-checklist.md) | pending | |
| [05c-chart-polish](steps/faz-12/05c-chart-polish.md) | pending | |
| [06-phase-12-e2e-and-plan](steps/faz-12/06-phase-12-e2e-and-plan.md) | pending | |

Phase 13 — Production hardening is planned in steps/faz-13 (OIDC, scheduled backups,
metrics, several processes, upgrade path); it needs the OIDC and backup-target answers.

## Latest handoff notes

### faz-12/04c-component-build — done (851431e)
- Has: cli component-build.ts (buildComponents, serveComponents: Vite lib build, shared-module shims), server option componentsDir at /_app-components/, ui app/component-bundle.ts (shareModules in main.tsx, loadComponentBundle before first render), scaffold component [--widget], docs/site/components.md
- Next step uses: theme tokens in views (bg-accent, rounded-sd...); e2e-ui.mjs checks the order_steps view
- Run: pnpm specdesk scaffold component <app> <name> && pnpm specdesk serve <app> --demo
- Decision: D-153
- Open: studio reload does not rebuild the bundle (restart serve); musl build of the image is checked only by the nightly e2e

### faz-12/04b-component-widgets — done (ace1c44)
- Has: spec field key `widget` (checkWidgets in load.ts; CM004), ui model/components.ts (contextOf, widgetText, WidgetProps), views.ts (FormField.widget, Cell.widget), app/component-view.tsx WidgetView used by list CellView and form ReadOnly; example purchasing components/status_steps.ts + .tsx on purchase_order.status
- Next step uses: registerComponent / registerComponentView (the served bundle must call both per components/<name>), loadComponents(dir, model) in cli/components.ts
- Run: pnpm specdesk render --text examples/purchasing /purchase_order
- Decision: D-152 (widgets show values; editing stays built in)
- Open: served UI does not load app views yet (04c); widgets are display-only

### faz-12/04a-component-blocks — done (048f0eb)
- Has: spec components.ts (readComponents, checkProps, PropSpec; CM001–CM003), views.ts componentBlock, model.components; ui model/components.ts (ComponentModule, registerComponent), dashboard.ts componentBlock/componentContext, app/component-view.tsx (registerComponentView, ComponentBlock); cli components.ts loadComponents (render); example purchasing components/order_steps.ts + .tsx on the activity page
- Next step uses: registerComponent/componentModule, componentContext(model, object, o), checkProps(spec, props, objects); components/tsconfig.json pattern (noEmit, checked by pnpm check)
- Run: pnpm specdesk render --text examples/purchasing /p/activity
- Decision: D-151 (two files per component; static props literal; data via one list query)
- Open: the served UI does not load app views yet (04c); a view uses plain <a> links

## Tried and dropped
- (none)
