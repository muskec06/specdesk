# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-3/05-list-view
**Report counter:** 0/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-12 Phase 3 interim](reports/2026-12-12-faz-3-ara.md)
**Completed phases:** 0, 1, 2

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | active |
| 4 | View language (kanban, master-detail, dashboard, custom page) | pending |
| 5 | Business logic (hooks, workflow, computed fields) | pending |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 3 — UI core

| Step | Status | Commit |
| --- | --- | --- |
| [01-ui-package](steps/faz-3/01-ui-package.md) | done | 88d0359 |
| [02-view-model](steps/faz-3/02-view-model.md) | done | 92d14d6 |
| [03-render-text](steps/faz-3/03-render-text.md) | done | 49b95ef |
| [04-app-shell](steps/faz-3/04-app-shell.md) | done | ddbca91 |
| [05-list-view](steps/faz-3/05-list-view.md) | pending | |
| [06-form-view](steps/faz-3/06-form-view.md) | pending | |
| [07-link-and-table-editors](steps/faz-3/07-link-and-table-editors.md) | pending | |
| [08-ui-e2e](steps/faz-3/08-ui-e2e.md) | pending | |
| [09-faz-4-plani](steps/faz-3/09-faz-4-plani.md) | pending | |

## Latest handoff notes

### 04-app-shell — done (ddbca91)
- Has: ui/src/app (App, Root sign-in gate, Shell nav/header, LoginPage, CommandPalette, useApp context); main.tsx; createHttpSource is AppSource (login/logout/spec); @specdesk/spec/browser; server `uiDir` (@fastify/static + SPA fallback); serve finds ui dist-app (`--api-only`)
- Next step uses: ObjectPage placeholder in app.tsx → replace with list/form screens; useApp() gives model, source, me, lang; QueryClient 401 → login
- Run: pnpm vitest run --project ui packages/ui/src/app
- Decision: D-047 (SPA served by serve, prefs in localStorage, browser-only spec entry)
- Open: 401-from-query path untested until 05 adds queries; `/_auth/me` now returns tenant {id,name}

### 03-render-text — done (49b95ef)
- Has: packages/ui/src/text/render.ts (`renderList`, `renderForm`, `renderNav`, `table`); packages/cli/src/render.ts (`renderCommand`); core data/sample.ts (`sampleData`, `creationOrder`, `SAMPLE_NOW`); goldens packages/cli/fixtures/render/*.txt
- Next step uses: `navigation(model, {lang, roles})`, `createHttpSource()`, `/_auth/login|me|logout`; serve built UI from packages/ui/dist-app
- Run: `pnpm specdesk render --text examples/purchasing /purchase_order/@1`
- Decision: D-046
- Open: create form does not show defaults yet (today/now) — handle in 06-form-view

### 02-view-model — done (92d14d6)
- Has: packages/ui/src/model — source.ts (`DataSource`, `createHttpSource`, `SourceError`), format.ts (`formatValue`, `recordTitle`), views.ts (`navigation`, `defaultColumns`, `listView`, `formView`, `loadListView`, `loadFormView`); src/node/record-source.ts (`createRecordSource(db, model, ctx)`)
- Next step uses: `loadListView/loadFormView(source, model, object, …, {lang, roles, userId})` → print view models; examples seed for `--seed`
- Run: `pnpm -s exec vitest run --project ui`
- Decision: D-045
- Open: tests that need PGlite in packages/ui use `// @vitest-environment node` on line 2

## Tried and dropped
- (none)
