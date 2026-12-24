# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05-gantt-view
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-24-faz-22-ara.md](reports/2026-12-24-faz-22-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21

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
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | done |
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | active |

## Phase 22 — Time and structure

| Step | Status | Commit |
| --- | --- | --- |
| [01a-time-zone-server](steps/faz-22/01a-time-zone-server.md) | done | e83cf9c |
| [01b-time-zone-screens](steps/faz-22/01b-time-zone-screens.md) | done | 6fef4ec |
| [02-studio-look](steps/faz-22/02-studio-look.md) | done | e02d448 |
| [03a-preview-server](steps/faz-22/03a-preview-server.md) | done | 9e2e049 |
| [03b-preview-screen](steps/faz-22/03b-preview-screen.md) | done | f76c7a3 |
| [04-tree-view](steps/faz-22/04-tree-view.md) | done | ecd4d03 |
| [05-gantt-view](steps/faz-22/05-gantt-view.md) | pending | |
| [06-phase-22-close](steps/faz-22/06-phase-22-close.md) | pending | |

## Latest handoff notes

### faz-22/04 — done (ecd4d03)

- Has: view type `tree` (`TreeViewDef`; `Field.tree` set in load.ts), `checkTree` in records.ts (DV025), `ListQuery.tree` + `children`, `GET /<object>/_tree/<field>?under=`, ui model/tree.ts + app/tree.tsx, `renderTree`, example `warehouse/places`
- Next step uses: places a view type is named in: spec views.ts, model.ts, field-access.ts, codes.ts, summary.ts; ui views.ts, view-editor.ts, studio-names.ts, i18n `studio.viewType.*`, screens.tsx; cli render.ts; studio-coverage.test.ts
- Run: `npx vitest run packages/core/src/data/tree.test.ts packages/ui/src/app/tree.test.tsx` (the first also nightly on PostgreSQL)
- Decision: D-243; `specdesk schema views` may be 2990 characters now
- Open: loops made before the view was added are missing in the tree (the list has them); tests leave folders in /tmp until the disk is full (`specdesk-*`); app chunk 282 of 290 KB, studio 77 of 80 KB

### faz-22/03b — done (f76c7a3)

- Has: page `/_preview` (ui app/preview.tsx: `PreviewFrame`, `previewSource`, `recordRoute`, `ownStorage`), messages in model/preview.ts, `PreviewScreen` in studio-draft.tsx, `studioSandbox` of the source; `Home`, `Page`, `ObjectPage` moved to app/screens.tsx
- Next step uses: a new view type goes into `ObjectPage` (screens.tsx) and is in the preview by itself; the frame reads `/<object>/@n` too
- Run: `node scripts/ui-preview.mjs` (edit drawn before Save, roles, refused writes; nightly), `npx vitest run packages/ui/src/app/preview.test.tsx`
- Decision: the frame draws at 1080 px, scaled to its card; one may walk inside it, a button leads back
- Open: the preview stands below the settings, so a long page scrolls to it; a tab with an older service worker shows no preview until "Reload"; app chunk budget 280 of 290 KB, studio 77 of 80 KB

### faz-22/03a — done (9e2e049)

- Has: `createSandboxes` (cli sandbox.ts: `open(model, as)`, `get(id, url)`, `close`), `sandbox`/`sandboxGet` of `StudioBackend`, `POST /_studio/sandbox` {path, ops, as?} → {id} or {lines}, `GET /_studio/sandbox/<id>/<api path>`; codes ST005 (read-only), ST006 (not kept, start again)
- Next step uses: `createHttpSource({ baseUrl: '/api/v1/_studio/sandbox/<id>' })` is a whole `AppSource`; `/_live` is ST006 there; the asker of `studioPreview` in studio-draft.tsx shows the pause and the last picture; `UI_CSP` (server app.ts) forbids frames
- Run: `npx vitest run packages/cli/src/sandbox.test.ts`
- Decision: D-242; step 03 split in two, the screen in a frame of its own address
- Open: the first picture takes 1.5–2 s (new database), later view edits reuse it; studio chunk 76 of 80 KB; hooks do not run, so fields a hook fills are empty

## Tried and dropped
- (none)
