# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-7/07a-page-blocks
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 7 interim (2)](reports/2026-12-13-faz-7-ara-2.md)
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
| [02-studio-shell](steps/faz-7/02-studio-shell.md) | done | 81003c8 |
| [03a-object-fields](steps/faz-7/03a-object-fields.md) | done | c41e750 |
| [03b-object-settings](steps/faz-7/03b-object-settings.md) | done | 564a392 |
| [04a-list-view-editor](steps/faz-7/04a-list-view-editor.md) | done | 34a02f8 |
| [04b-form-kanban-editor](steps/faz-7/04b-form-kanban-editor.md) | done | 5cb99bb |
| [05-apply-changes](steps/faz-7/05-apply-changes.md) | done | 4b96b4e |
| [06-roles-and-workflow](steps/faz-7/06-roles-and-workflow.md) | done | 673bb03 |
| [07a-page-blocks](steps/faz-7/07a-page-blocks.md) | pending | |
| [07b-menu-editor](steps/faz-7/07b-menu-editor.md) | pending | |
| [08-yaml-source-and-sync](steps/faz-7/08-yaml-source-and-sync.md) | pending | |
| [09-studio-e2e](steps/faz-7/09-studio-e2e.md) | pending | |
| [10-faz-8-plani](steps/faz-7/10-faz-8-plani.md) | pending | |

## Latest handoff notes

### 06-roles-and-workflow — done (673bb03)
- Has: ui model/access-editor.ts (permissionRows, permissionOps, workflowOf, transitionOps, add/removeTransitionOps, newWorkflowOps, finalOps, initialOps, workflowDiagram, renderAccess), app/access-editor.tsx (PermissionsEditor, WorkflowEditor, Diagram) inside ObjectEditor (one draft per file)
- patchYaml keeps unchanged hand-wrapped flow entries (wrappedEntries); golden fixtures/studio/purchase-request-access.yaml
- Next step uses: useStudioDraft, studio item kinds (page), renderViews pattern for the text dump
- Run: pnpm specdesk render --text examples/purchasing /studio/object/purchase_request
- Decision: D-098; interim report docs/reports/2026-12-13-faz-7-ara-2.md

### 05-apply-changes — done (4b96b4e)
- Has: server host.ts (createAppHost: reload, listen, close), studio routes GET /_studio/plan, POST /_studio/apply (StudioPlan); cli createStudioBackend(dir, {db}) plan/apply; serve uses the host
- UI: studio Migration banner (plan, Apply, destructive checkbox); AppState.reloadModel(); fake source studioPlan/appliedModel
- Next step uses: StudioOptions.onApplied, useStudioDraft, reloadModel
- Run: pnpm vitest run packages/cli/src/studio-apply.test.ts
- Decision: D-097
- Open: jobs runner and hook modules keep the startup model (ESM import cache) until restart

### 04b-form-kanban-editor — done (5cb99bb)
- Has: ui model/view-editor.ts (formLayout, sectionOps, moveFieldOps, addSectionOps, removeSectionOps, moveSectionOps, newLayoutOps, kanbanSettings, kanbanOps, openView), app/view-editor.tsx (LayoutForm, KanbanForm, shared FieldList)
- patchYaml: new lines follow the file's bracket spacing; short plain lists in new values are one-line (D-096); golden fixtures/studio/item-views.yaml
- Next step uses: useStudioDraft, the studio check panel; viewRoute(object, view, type)
- Run: pnpm specdesk render --text examples/purchasing /studio/view/item
- Open: field rename does not update views (VW002); calendar/master-detail edited as YAML in 08

## Tried and dropped
- (none)
