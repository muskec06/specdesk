# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-7/04a-list-view-editor
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 7 interim](reports/2026-12-13-faz-7-ara.md)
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
| [04a-list-view-editor](steps/faz-7/04a-list-view-editor.md) | pending | |
| [04b-form-kanban-editor](steps/faz-7/04b-form-kanban-editor.md) | pending | |
| [05-apply-changes](steps/faz-7/05-apply-changes.md) | pending | |
| [06-roles-and-workflow](steps/faz-7/06-roles-and-workflow.md) | pending | |
| [07-pages-and-menu](steps/faz-7/07-pages-and-menu.md) | pending | |
| [08-yaml-source-and-sync](steps/faz-7/08-yaml-source-and-sync.md) | pending | |
| [09-studio-e2e](steps/faz-7/09-studio-e2e.md) | pending | |
| [10-faz-8-plani](steps/faz-7/10-faz-8-plani.md) | pending | |

## Latest handoff notes

### 03b-object-settings — done (564a392)
- Has: ui model/object-editor.ts (settingsOf, settingOps, renameOps, moveOps, objectHead, headOps); ObjectEditor settings row, ↑/↓, rename, head; StudioPage NewObject form; studioModel(…, files); AppSource.studioFiles/studioCreateObject; server POST /_studio/object; patchYaml rename/move ops
- Next step uses: the same dry-run + patch flow for views/<object>.yaml; FieldRow/objectFields pattern for view rows; studio golden fixtures in packages/cli/fixtures/studio
- Run: npx vitest run --project ui packages/ui/src/app/object-editor.test.tsx
- Decision: D-094 (studio-only rename/move ops; renamed_from on rename; collection style kept)
- Open: rename does not update views (check shows VW002); interim report docs/reports/2026-12-13-faz-7-ara.md

### 03a-object-fields — done (c41e750)
- Has: ui model/object-editor.ts (objectFields, editOps, addFieldOps, removeFieldOps, renderObjectFields, FIELD_TYPES); app/object-editor.tsx (ObjectEditor in StudioPage for kind object); AppSource.studioFile/studioPatch; fakeSource({studioFiles, studioDiagnose}); render --text /studio/object/<name> adds the field table
- Next step uses: FieldRow + editOps pattern for type settings; PatchOp {at,set|remove}; golden packages/cli/fixtures/studio/supplier-edited.yaml
- Run: npx vitest run --project ui packages/ui/src/app/object-editor.test.tsx
- Decision: D-093 (dry run returns text; patchYaml node values, no folding, unchanged lines kept)
- Open: yaml is now in the UI bundle (could lazy-load the studio route later)

### 02-studio-shell — done (81003c8)
- Has: packages/ui/src/model/studio.ts (studioModel, renderStudio, studioFile, StudioCheck); app/studio.tsx (StudioPage at /studio and /studio/:kind/:name); nav link when me.studio; AppSource.studioCheck?; fakeSource({studio}); server me.studio (authRoutes studioRole); render --text /studio[/<kind>/<name>]
- Next step uses: StudioPage's selected item (kind object → objects/<name>.yaml) as the editor slot; source needs studioFile/patch methods (HTTP: GET file, POST patch)
- Run: npx vitest run --project ui packages/ui/src/app/studio.test.tsx
- Decision: studio items are objects, views (one per object views file) and pages (views/_app.yaml); check groups link to their item
- Open: UI model is the server's loaded model (old until 05); invalid spec on disk shows only in the check panel

## Tried and dropped
- (none)
