# Phase 12 — history

Old handoff notes moved out of STATUS.md.

### faz-12/01-app-theme — done (c4d3e49)
- Has: spec/theme.ts (themeTokens, themeCss, themeSummary, accentProblem, passingStep, THEME_*), app.yaml `theme:`, TH001/TH002; ui app/theme.ts (applyTheme/useAppTheme), studio App → Theme (theme-editor.tsx, model/theme-editor.ts), logo in sidebar/login, public GET /_brand
- Next step uses: `--sd-*` tokens (radius/density/font now theme-driven); AppDef.theme; ThemePreview for previews
- Run: pnpm specdesk render --text examples/purchasing /
- Decision: D-146 (schema budget 2450, system fonts only)
- Open: examples now themed (purchasing teal/slate/large, inventory orange/stone/small/compact)

### faz-12/02a-page-layout — done (4b16bb9)
- Has: spec views.ts (checkBlocks/checkLinks, section/tabs schemas, page columns/header), model Block.span/spanMd/card, PageDef.columns/header; ui dashboard.tsx (Grid, SectionView, TabsView, PageHeader), model/dashboard.ts (SectionModel, TabsModel), text gridRows/renderDashboard; docs/site/pages.md
- Next step uses: page-editor.ts BlockRow.group (section/tabs read-only today), blockOps/addBlockOps; VW012–VW014
- Run: pnpm specdesk render --text examples/purchasing /p/overview
- Decision: D-147 (width → span without alias; one nesting level)
- Open: overview in the studio shows section/tabs as "edit in source" until 02b

### faz-12/02b-page-layout-studio — done (cdec689)
- Has: ui model/page-editor.ts (BlockRow.path/siblings/children/tabs, TabRow, pageOps, tabOps, removeRowOps, moveRowOps, INNER_KINDS, PAGE_SETTINGS), app/page-editor.tsx (PageSettings, BlockList, AddBlock, TabsEditor); cli golden fixtures/studio/app-layout.yaml
- Next step uses: addBlockOps(page, kind, object, lang, container) for new block kinds of 03; BLOCK_SETTINGS per kind
- Run: pnpm specdesk render --text examples/purchasing /studio/page/overview
- Open: removeBlockOps/moveBlockOps kept for the cli/agents (top level only)

### faz-12/03a-data-blocks — done (b3078cc)
- Has: spec views.ts (timeline/progress/compare schemas, dataBlock), ui model/dashboard.ts (timeline(), progress(), compare(), periodRange), dashboard.tsx components, text render, studio settings; purchasing page `activity`
- Next step uses: BLOCK_KINDS/INNER_KINDS + BLOCK_SETTINGS in model/page-editor.ts; Cell/DashboardModel in model/dashboard.ts; checkBlock in views.ts
- Run: pnpm specdesk render --text examples/purchasing /p/activity
- Decision: D-148 (compare period on the block; progress tone thresholds)
- Open: timeline text form prints no record links (ids differ per run)

### faz-12/03b-image-gallery-blocks — done (0108449)
- Has: spec views.ts (image/gallery schemas, pictureBlock, checkTo; VW015), ui model/dashboard.ts (Picture, ImageModel, GalleryModel, pictures()), dashboard.tsx Figure, text render `alt [file]`, studio settings (images one per line, imageOps); purchasing page `catalog` + assets/catalog/*.svg
- Next step uses: BLOCK_KINDS/BLOCK_SETTINGS/newBlock in model/page-editor.ts; addBlockOps(..., container, field); loadDashboard one() dispatch for blocks without a required object
- Run: pnpm specdesk render --text examples/purchasing /p/catalog
- Decision: D-149 (one picture source per block; record pictures read 50 rows, keep those with a file)
- Open: demo seed has no item photos, so the record gallery is empty in the golden (UI test covers it)

### faz-12/03c-record-block — done (223110f)
- Has: spec views.ts (record schema, recordBlock; VW016), ui model/dashboard.ts (RecordBlockModel, recordBlock(), quickEntry()), app/record-block.tsx (RecordBlock, QuickEntry with Widget), text render (record/form lines), studio settings; purchasing activity page: "Largest order" and "Quick supplier"
- Next step uses: BlockView switch in app/dashboard.tsx and renderDashboard in text/render.ts (custom components need both a UI and a text form); quickEntry(model, object, fields, o, extra)
- Run: pnpm specdesk render --text examples/purchasing /p/activity
- Decision: D-150 (record picking rules; quick entry only for roles that may create)
- Open: quick entry has no tables or files (use the full form); history times are UI-only

### faz-12/04a-component-blocks — done (048f0eb)
- Has: spec components.ts (readComponents, checkProps, PropSpec; CM001–CM003), views.ts componentBlock, model.components; ui model/components.ts (ComponentModule, registerComponent), dashboard.ts componentBlock/componentContext, app/component-view.tsx (registerComponentView, ComponentBlock); cli components.ts loadComponents (render); example purchasing components/order_steps.ts + .tsx on the activity page
- Next step uses: registerComponent/componentModule, componentContext(model, object, o), checkProps(spec, props, objects); components/tsconfig.json pattern (noEmit, checked by pnpm check)
- Run: pnpm specdesk render --text examples/purchasing /p/activity
- Decision: D-151 (two files per component; static props literal; data via one list query)
- Open: the served UI does not load app views yet (04c); a view uses plain <a> links

### faz-12/04b-component-widgets — done (ace1c44)
- Has: spec field key `widget` (checkWidgets in load.ts; CM004), ui model/components.ts (contextOf, widgetText, WidgetProps), views.ts (FormField.widget, Cell.widget), app/component-view.tsx WidgetView used by list CellView and form ReadOnly; example purchasing components/status_steps.ts + .tsx on purchase_order.status
- Next step uses: registerComponent / registerComponentView (the served bundle must call both per components/<name>), loadComponents(dir, model) in cli/components.ts
- Run: pnpm specdesk render --text examples/purchasing /purchase_order
- Decision: D-152 (widgets show values; editing stays built in)
- Open: served UI does not load app views yet (04c); widgets are display-only

### faz-12/04c-component-build — done (851431e)
- Has: cli component-build.ts (buildComponents, serveComponents: Vite lib build, shared-module shims), server option componentsDir at /_app-components/, ui app/component-bundle.ts (shareModules in main.tsx, loadComponentBundle before first render), scaffold component [--widget], docs/site/components.md
- Next step uses: theme tokens in views (bg-accent, rounded-sd...); e2e-ui.mjs checks the order_steps view
- Run: pnpm specdesk scaffold component <app> <name> && pnpm specdesk serve <app> --demo
- Decision: D-153
- Open: studio reload does not rebuild the bundle (restart serve); musl build of the image is checked only by the nightly e2e

### faz-12/05a-visual-checks — done (ca0246d)
- Has: scripts/ui-visual.mjs (demo server, 10 screens x light/dark x 1280/390, axe-core, visual-out/summary.md, --only <screen>), nightly job ui-visual; spec theme.ts onSoft (accent passes on its soft tint); calendar cells use an sr-only date
- Next step uses: node scripts/ui-visual.mjs after build:app; screenshots in visual-out/ (before set)
- Run: pnpm -s --filter @specdesk/ui build:app && node scripts/ui-visual.mjs --only form
- Decision: D-154 (axe-core MPL-2.0, dev only)
- Open (05b): phone top bar crowded, child table cells truncate on phone; minor axe empty-table-header on report/pivot first column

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
| [05c-chart-polish](steps/faz-12/05c-chart-polish.md) | done | fef49d6 |
| [06-phase-12-e2e-and-plan](steps/faz-12/06-phase-12-e2e-and-plan.md) | done | 11ffbf5 |

### faz-12/05b-visual-checklist — done (65fade6)
- Has: docs/design-checklist.md (10 items, per-screen result); tokens.css motion classes sd-fade-in/sd-pop-in/sd-slide-in (reduced-motion off); phone fixes in list.tsx, shell.tsx, dashboard.tsx, report.tsx, table-editor.tsx; ui-visual.mjs page-overflow check
- Next step uses: node scripts/ui-visual.mjs --only report|dashboard for chart screenshots; before set of 05a is the nightly artifact
- Run: pnpm -s --filter @specdesk/ui build:app && node scripts/ui-visual.mjs
- Decision: D-155
- Open: month calendar events cut on phone; example logo text unreadable on dark sidebar; chart label size (05c)

### faz-12/05c-chart-polish — done (fef49d6)
- Has: ui app/charts.tsx (useWidth, Tip, fit; Bars/Line/Donut take w and onTip; crosshair on lines), charts.test.tsx; dashboard tab row scrolls; interim report 3 with before/after images in docs/reports/img/
- Next step uses: node scripts/ui-visual.mjs (all screens green); docs/design-checklist.md
- Run: pnpm -s --filter @specdesk/ui build:app && node scripts/ui-visual.mjs --only dashboard
- Decision: D-156
- Open: tooltips are pointer-only (the data table serves keyboard users); month calendar cut on phones

### faz-12/06-phase-12-e2e-and-plan — done (11ffbf5)
- Has: evals task theme-layout (+ replay; results 2026-12-18-sonnet-subagent-theme.jsonl, 6/6); VW007 names the fix for settings beside a block kind; schema views compacted (2586, budget 2600); ui-visual CONTENT checks of the themed example; phase-end report
- Next step uses: docs/steps/faz-13/01-oidc-sign-in.md; login page (app/login.tsx), sessions (server auth)
- Run: node scripts/ui-visual.mjs; node packages/evals/dist/agent-cli.js prepare theme-layout <wd>
- Decision: D-157
- Open: Phase 13 needs the user's go-ahead and the backup target; nightly ui-visual and the Alpine component bundle are proven only by the first nightly run
