# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-12/04c
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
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
| [04c-component-build](steps/faz-12/04c-component-build.md) | pending | |
| [05-visual-polish](steps/faz-12/05-visual-polish.md) | pending | |
| [06-phase-12-e2e-and-plan](steps/faz-12/06-phase-12-e2e-and-plan.md) | pending | |

Phase 13 — Production hardening is planned in steps/faz-13 (OIDC, scheduled backups,
metrics, several processes, upgrade path); it needs the OIDC and backup-target answers.

## Latest handoff notes

### faz-12/04b-component-widgets — done (ace1c44)
- Has: spec field key `widget` (checkWidgets in load.ts; CM004), ui model/components.ts (contextOf, widgetText, WidgetProps), views.ts (FormField.widget, Cell.widget), app/component-view.tsx WidgetView used by list CellView and form ReadOnly; example purchasing components/status_steps.ts + .tsx on purchase_order.status
- Next step uses: registerComponent / registerComponentView (the served bundle must call both per components/<name>), loadComponents(dir, model) in cli/components.ts
- Run: pnpm specdesk render --text examples/purchasing /purchase_order
- Decision: D-152 (widgets show values; editing stays built in)
- Open: table fields cannot take a widget (schema says all types; table schema lacks it)

### faz-12/04a-component-blocks — done (048f0eb)
- Has: spec components.ts (readComponents, checkProps, PropSpec; CM001–CM003), views.ts componentBlock, model.components; ui model/components.ts (ComponentModule, registerComponent), dashboard.ts componentBlock/componentContext, app/component-view.tsx (registerComponentView, ComponentBlock); cli components.ts loadComponents (render); example purchasing components/order_steps.ts + .tsx on the activity page
- Next step uses: registerComponent/componentModule, componentContext(model, object, o), checkProps(spec, props, objects); components/tsconfig.json pattern (noEmit, checked by pnpm check)
- Run: pnpm specdesk render --text examples/purchasing /p/activity
- Decision: D-151 (two files per component; static props literal; data via one list query)
- Open: the served UI does not load app views yet (04c); a view uses plain <a> links

### faz-12/03c-record-block — done (223110f)
- Has: spec views.ts (record schema, recordBlock; VW016), ui model/dashboard.ts (RecordBlockModel, recordBlock(), quickEntry()), app/record-block.tsx (RecordBlock, QuickEntry with Widget), text render (record/form lines), studio settings; purchasing activity page: "Largest order" and "Quick supplier"
- Next step uses: BlockView switch in app/dashboard.tsx and renderDashboard in text/render.ts (custom components need both a UI and a text form); quickEntry(model, object, fields, o, extra)
- Run: pnpm specdesk render --text examples/purchasing /p/activity
- Decision: D-150 (record picking rules; quick entry only for roles that may create)
- Open: quick entry has no tables or files (use the full form); history times are UI-only

## Tried and dropped
- (none)
