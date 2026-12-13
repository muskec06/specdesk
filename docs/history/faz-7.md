# Phase 7 — history

## Phase 7 — Low-code studio

| Step | Status | Commit |
| --- | --- | --- |
| [01-studio-api](steps/faz-7/01-studio-api.md) | done | c77c94b |
| [02-studio-shell](steps/faz-7/02-studio-shell.md) | done | 81003c8 |
| [03a-object-fields](steps/faz-7/03a-object-fields.md) | done | c41e750 |
| [03b-object-settings](steps/faz-7/03b-object-settings.md) | done | 564a392 |
| [04a-list-view-editor](steps/faz-7/04a-list-view-editor.md) | done | 34a02f8 |
| [04b-form-kanban-editor](steps/faz-7/04b-form-kanban-editor.md) | done | 5cb99bb |
| [05-apply-changes](steps/faz-7/05-apply-changes.md) | done | 4b96b4e |
| [06-roles-and-workflow](steps/faz-7/06-roles-and-workflow.md) | done | 673bb03 |
| [07a-page-blocks](steps/faz-7/07a-page-blocks.md) | done | 7c3cfe0 |
| [07b-menu-editor](steps/faz-7/07b-menu-editor.md) | done | 8e6be2b |
| [08-yaml-source-and-sync](steps/faz-7/08-yaml-source-and-sync.md) | done | 9956fdc |
| [09-studio-e2e](steps/faz-7/09-studio-e2e.md) | done | 3d76662 |
| [10-faz-8-plani](steps/faz-7/10-faz-8-plani.md) | done | 6b3696c |

Old handoff notes moved out of STATUS.md.

### 01-studio-api — done (c77c94b)
- Has: packages/server/src/studio.ts (studioRoutes, StudioBackend, StudioError, ST001–ST004); packages/cli/src/studio.ts (createStudioBackend, tagOf); serve --studio [--studio-role]
- Next step uses: GET /api/v1/_studio/files|file?path=|check, POST patch {path, ops, dry_run, base}, PUT file {path, yaml, dry_run, base} → {ok, written, tag, changes, diagnostics[{file,line,code,message,hint}]}
- Run: npx vitest run --project node packages/cli/src/studio.test.ts
- Decision: D-092 (backend injected into the server; content tags; role flag)
- Open: model reload after writes moved to 05; deleting files not in the studio API yet

### 02-studio-shell — done (81003c8)
- Has: packages/ui/src/model/studio.ts (studioModel, renderStudio, studioFile, StudioCheck); app/studio.tsx (StudioPage at /studio and /studio/:kind/:name); nav link when me.studio; AppSource.studioCheck?; fakeSource({studio}); server me.studio (authRoutes studioRole); render --text /studio[/<kind>/<name>]
- Next step uses: StudioPage's selected item (kind object → objects/<name>.yaml) as the editor slot; source needs studioFile/patch methods (HTTP: GET file, POST patch)
- Run: npx vitest run --project ui packages/ui/src/app/studio.test.tsx
- Decision: studio items are objects, views (one per object views file) and pages (views/_app.yaml); check groups link to their item
- Open: UI model is the server's loaded model (old until 05); invalid spec on disk shows only in the check panel

### 03a-object-fields — done (c41e750)
- Has: ui model/object-editor.ts (objectFields, editOps, addFieldOps, removeFieldOps, renderObjectFields, FIELD_TYPES); app/object-editor.tsx (ObjectEditor in StudioPage for kind object); AppSource.studioFile/studioPatch; fakeSource({studioFiles, studioDiagnose}); render --text /studio/object/<name> adds the field table
- Next step uses: FieldRow + editOps pattern for type settings; PatchOp {at,set|remove}; golden packages/cli/fixtures/studio/supplier-edited.yaml
- Run: npx vitest run --project ui packages/ui/src/app/object-editor.test.tsx
- Decision: D-093 (dry run returns text; patchYaml node values, no folding, unchanged lines kept)
- Open: yaml is now in the UI bundle (could lazy-load the studio route later)

### 03b-object-settings — done (564a392)
- Has: ui model/object-editor.ts (settingsOf, settingOps, renameOps, moveOps, objectHead, headOps); ObjectEditor settings row, ↑/↓, rename, head; StudioPage NewObject form; studioModel(…, files); AppSource.studioFiles/studioCreateObject; server POST /_studio/object; patchYaml rename/move ops
- Next step uses: the same dry-run + patch flow for views/<object>.yaml; FieldRow/objectFields pattern for view rows; studio golden fixtures in packages/cli/fixtures/studio
- Run: npx vitest run --project ui packages/ui/src/app/object-editor.test.tsx
- Decision: D-094 (studio-only rename/move ops; renamed_from on rename; collection style kept)
- Open: rename does not update views (check shows VW002); interim report docs/reports/2026-12-13-faz-7-ara.md

### 04a-list-view-editor — done (34a02f8)
- Has: ui model/view-editor.ts (objectViews, listSettings, listOps, addListViewOps, removeViewOps, renderViews, viewRoute), app/view-editor.tsx (ViewEditor, ListForm), app/studio-draft.tsx (useStudioDraft shared by editors)
- Server POST /_studio/preview {path, ops, route} → {code, text}; CLI backend renders with renderCommand(args, env, overrides)
- Next step uses: useStudioDraft(path, checked), objectViews rows (type), viewRoute for kanban/form previews
- Run: pnpm specdesk render --text examples/purchasing /studio/view/item
- Decision: D-095 (text preview server-side, edits locked during dry run)
- Open: field rename in object editor does not update views (VW002 remains)

### 04b-form-kanban-editor — done (5cb99bb)
- Has: ui model/view-editor.ts (formLayout, sectionOps, moveFieldOps, addSectionOps, removeSectionOps, moveSectionOps, newLayoutOps, kanbanSettings, kanbanOps, openView), app/view-editor.tsx (LayoutForm, KanbanForm, shared FieldList)
- patchYaml: new lines follow the file's bracket spacing; short plain lists in new values are one-line (D-096); golden fixtures/studio/item-views.yaml
- Next step uses: useStudioDraft, the studio check panel; viewRoute(object, view, type)
- Run: pnpm specdesk render --text examples/purchasing /studio/view/item
- Open: field rename does not update views (VW002); calendar/master-detail edited as YAML in 08

### 05-apply-changes — done (4b96b4e)
- Has: server host.ts (createAppHost: reload, listen, close), studio routes GET /_studio/plan, POST /_studio/apply (StudioPlan); cli createStudioBackend(dir, {db}) plan/apply; serve uses the host
- UI: studio Migration banner (plan, Apply, destructive checkbox); AppState.reloadModel(); fake source studioPlan/appliedModel
- Next step uses: StudioOptions.onApplied, useStudioDraft, reloadModel
- Run: pnpm vitest run packages/cli/src/studio-apply.test.ts
- Decision: D-097
- Open: jobs runner and hook modules keep the startup model (ESM import cache) until restart

### 06-roles-and-workflow — done (673bb03)
- Has: ui model/access-editor.ts (permissionRows, permissionOps, workflowOf, transitionOps, add/removeTransitionOps, newWorkflowOps, finalOps, initialOps, workflowDiagram, renderAccess), app/access-editor.tsx (PermissionsEditor, WorkflowEditor, Diagram) inside ObjectEditor (one draft per file)
- patchYaml keeps unchanged hand-wrapped flow entries (wrappedEntries); golden fixtures/studio/purchase-request-access.yaml
- Next step uses: useStudioDraft, studio item kinds (page), renderViews pattern for the text dump
- Run: pnpm specdesk render --text examples/purchasing /studio/object/purchase_request
- Decision: D-098; interim report docs/reports/2026-12-13-faz-7-ara-2.md

### 07a-page-blocks — done (7c3cfe0)
- Has: ui model/page-editor.ts (pageOf, pageNames, blockOps, addBlockOps, moveBlockOps, removeBlockOps, newPageOps, renderPage), app/page-editor.tsx (PageEditor, BlockCard), studio NewPage form; studioModel(…, pages)
- Preview: /p/<page> via studioPreview; golden fixtures/studio/app-pages.yaml
- Next step uses: views/_app.yaml draft (useStudioDraft), pageNames, the studio file query ['studio','file','views/_app.yaml']
- Run: pnpm specdesk render --text examples/purchasing /studio/page/overview
- Decision: D-099
- Open: scaffold's menu write pads lists ([ a, b ]) — fix with the menu editor in 07b

### 09-studio-e2e — done (3d76662)
- What's there: ui/src/e2e/studio.test.tsx (create object → apply → list column → record → KPI); e2e global-setup studioServer (serve --studio on a temp copy); evals task studio-extend + apps/studio-library; ui-smoke step 10-studio
- Next step uses: StudioOptions.onWritten (serve reloads when plan has nothing pending); prepareApp skips missing spec dirs
- Run: npx vitest run --project ui-e2e packages/ui/src/e2e/studio.test.tsx
- Decision: D-102 (reload on save when no migration is pending)
- Open: field rename does not update views (VW002); object editor table got min widths (smoke screenshot)

### 08-yaml-source-and-sync — done (9956fdc)
- Has: ui app/source-editor.tsx (SourceEditor), studio-draft.tsx (useDiskTag, studioWatch.ms, keep/take choice), Editor/Source tabs in StudioPage; AppSource.studioWrite (PUT /_studio/file); fake studioWrite + studioExternalWrite
- Next step uses: studioWatch.ms (set low in tests), the studio routes for the e2e scenario (09)
- Run: pnpm vitest run packages/ui/src/app/studio-sync.test.tsx
- Decision: D-101
- Open: field rename still does not update views (VW002) — the source tab is the manual fix

### 07b-menu-editor — done (8e6be2b)
- Has: ui model/menu-editor.ts (menuOf, groupOps, moveItemOps, addGroupOps, removeGroupOps, moveGroupOps, putOnMenuOps, menuChoices, renderMenu), app/menu-editor.tsx (MenuEditor, MenuButton); studio kind `app` (/studio/app/menu)
- cli yaml-style.ts (keepLines) shared by patchYaml and scaffold's addToMenu/removeFromMenu; golden fixtures/studio/app-menu.yaml
- Next step uses: every studio editor writes through useStudioDraft → patch ops; YAML source view (08) can reuse PUT /_studio/file
- Run: pnpm specdesk render --text examples/purchasing /studio/app/menu
- Decision: D-100

### 10-faz-8-plani — done (6b3696c)
- What's there: docs/steps/faz-8/01..11 (files, attachment UI, export, import, report spec/UI, print, PDF, app i18n, e2e, Phase 9 plan); Phase 7 table and notes in docs/history/faz-7.md; report docs/reports/2026-12-13-faz-7-faz-sonu.md
- Next step uses: `attachment` field type (spec, validate.ts metadata only today), Fastify app in packages/server/src/app.ts
- Run: python3 scripts/progress.py
- Open: PDF approach is decided in faz-8/08 (license, image size); field rename vs views (VW002)
