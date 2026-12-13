# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-7/10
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
| [07a-page-blocks](steps/faz-7/07a-page-blocks.md) | done | 7c3cfe0 |
| [07b-menu-editor](steps/faz-7/07b-menu-editor.md) | done | 8e6be2b |
| [08-yaml-source-and-sync](steps/faz-7/08-yaml-source-and-sync.md) | done | 9956fdc |
| [09-studio-e2e](steps/faz-7/09-studio-e2e.md) | done | 3d76662 |
| [10-faz-8-plani](steps/faz-7/10-faz-8-plani.md) | pending | |

## Latest handoff notes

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

## Tried and dropped
- (none)
