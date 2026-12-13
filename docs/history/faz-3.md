# Phase 3 — handoff notes (archived)

## Phase 3 — UI core

| Step | Status | Commit |
| --- | --- | --- |
| [01-ui-package](../steps/faz-3/01-ui-package.md) | done | 88d0359 |
| [02-view-model](../steps/faz-3/02-view-model.md) | done | 92d14d6 |
| [03-render-text](../steps/faz-3/03-render-text.md) | done | 49b95ef |
| [04-app-shell](../steps/faz-3/04-app-shell.md) | done | ddbca91 |
| [05-list-view](../steps/faz-3/05-list-view.md) | done | 51e78eb |
| [06-form-view](../steps/faz-3/06-form-view.md) | done | 04364b3 |
| [07-link-and-table-editors](../steps/faz-3/07-link-and-table-editors.md) | done | 3f1c3ae |
| [08-ui-e2e](../steps/faz-3/08-ui-e2e.md) | done | 7c81cd6 |
| [09-faz-4-plani](../steps/faz-3/09-faz-4-plani.md) | done | 2d732ae |

### 01-ui-package — done (88d0359)
- Has: packages/ui — styles/tokens.css (CSS vars + Tailwind `@theme inline`), i18n.ts (`t`, `label`, `Lang`), components/ (button, fields, feedback, overlays), gallery.tsx (Vite entry, `build:app` → dist-app)
- Next step uses: `label(text, lang)` for spec labels; ui tsconfig references only spec — add `../core` reference for the record-service adapter
- Run: `pnpm -s exec vitest run --project ui`
- Decision: none new (D-041 applied); Vitest `projects` node + ui (jsdom, setup polyfills for Radix)
- Open: import user-event as `{ userEvent }` (NodeNext types)

### 02-view-model — done (92d14d6)
- Has: packages/ui/src/model — source.ts (`DataSource`, `createHttpSource`, `SourceError`), format.ts (`formatValue`, `recordTitle`), views.ts (`navigation`, `defaultColumns`, `listView`, `formView`, `loadListView`, `loadFormView`); src/node/record-source.ts (`createRecordSource(db, model, ctx)`)
- Next step uses: `loadListView/loadFormView(source, model, object, …, {lang, roles, userId})` → print view models; examples seed for `--seed`
- Run: `pnpm -s exec vitest run --project ui`
- Decision: D-045
- Open: tests that need PGlite in packages/ui use `// @vitest-environment node` on line 2

### 03-render-text — done (49b95ef)
- Has: packages/ui/src/text/render.ts (`renderList`, `renderForm`, `renderNav`, `table`); packages/cli/src/render.ts (`renderCommand`); core data/sample.ts (`sampleData`, `creationOrder`, `SAMPLE_NOW`); goldens packages/cli/fixtures/render/*.txt
- Next step uses: `navigation(model, {lang, roles})`, `createHttpSource()`, `/_auth/login|me|logout`; serve built UI from packages/ui/dist-app
- Run: `pnpm specdesk render --text examples/purchasing /purchase_order/@1`
- Decision: D-046
- Open: create form does not show defaults yet (today/now) — handle in 06-form-view

### 04-app-shell — done (ddbca91)
- Has: ui/src/app (App, Root sign-in gate, Shell nav/header, LoginPage, CommandPalette, useApp context); main.tsx; createHttpSource is AppSource (login/logout/spec); @specdesk/spec/browser; server `uiDir` (@fastify/static + SPA fallback); serve finds ui dist-app (`--api-only`)
- Next step uses: ObjectPage placeholder in app.tsx → replace with list/form screens; useApp() gives model, source, me, lang; QueryClient 401 → login
- Run: pnpm vitest run --project ui packages/ui/src/app
- Decision: D-047 (SPA served by serve, prefs in localStorage, browser-only spec entry)
- Open: 401-from-query path untested until 05 adds queries; `/_auth/me` now returns tenant {id,name}

### 05-list-view — done (51e78eb)
- Has: ui/src/app/list.tsx (`ListPage`: FilterBar, TanStack Table, pager, skeleton/empty/error, keys); model/filters.ts (`parseFilters`, `addFilter`, `removeFilter`, `toggleSort`, `sortOf`, `pageQuery`, `operatorsFor`, `filterableFields`); components `NativeSelect`; Column has `type`; testing/fake-source.ts (`fakeSource`)
- Next step uses: ObjectPage form placeholder in app.tsx (`data-testid="page"`) → FormPage; `loadFormView`; fakeSource for tests (insert/update reject today — extend)
- Run: pnpm vitest run --project ui packages/ui/src/app
- Decision: D-048 (URL = query string, sort cycle, filter bar, keys)
- Open: link fields not filterable until the link picker (07)

### 06-form-view — done (04364b3)
- Has: ui/src/app/form.tsx (`FormPage`: Widget per type, ReadOnly, History, delete dialog, leave guard via useBlocker, Ctrl/⌘S); views `loadFormData`, ViewOptions.now (create defaults); spec `defaultValue` (moved from core); App uses createBrowserRouter/createMemoryRouter; fakeSource has insert/update/remove/audit
- Next step uses: Widget in form.tsx (link and table fields are read-only today: `editable` excludes `f.link`/`f.table`); `source.lookup`/`list` for the picker; FormField.link/table
- Run: pnpm vitest run --project ui packages/ui/src/app/form.test.tsx
- Decision: D-049
- Open: attachment upload is a placeholder (Phase 8); 'today' default is the UTC date

### 07-link-and-table-editors — done (3f1c3ae)
- Has: ui/src/app/link-picker.tsx (`LinkPicker`, `pickQuery`), table-editor.tsx (`TableEditor`, `newRow`), widgets.tsx (`Widget`, `toApi`, `rowsToApi`, `editableField`, `labelClass`); FormField.table rows have `issues` by child field; fakeSource supports `[like]`
- Next step uses: the built UI served by `specdesk serve` (dist-app); roles buyer/requester/approver of examples/purchasing; Playwright at /opt/pw-browsers (nightly only, D-011)
- Run: pnpm vitest run --project ui packages/ui/src/app/editors.test.tsx
- Decision: D-050
- Open: computed child values (amount) are shown as stored until Phase 5 computes them live

### 08-ui-e2e — done (7c81cd6)
- Has: packages/ui/src/e2e (global-setup.ts starts server on PGlite in Node; purchasing.test.tsx drives App over HTTP with a cookie jar; users.ts); vitest project `ui-e2e`; goldens pr-form, item-list, supplier-list, supplier-form; scripts/ui-smoke.mjs (`pnpm smoke:ui`) + nightly job `ui-smoke` (run 49040379545 green, screenshots artifact); styles/tokens.test.ts (AA contrast)
- Next step uses: docs/PROJECT.md Phase 4 section; this phase's notes for the report
- Run: pnpm vitest run --project ui-e2e
- Decision: D-051; light success/warning tokens darkened for AA
- Open: the interim report due at 4/4 is folded into the Phase 3 report (next step); e2e tests in purchasing.test.tsx run in order (the order test uses the request)

### 09-faz-4-plani — done (2d732ae)
- Has: docs/steps/faz-4/01..10; D-052 (view spec format), D-053 (saved filters in sd_core); Phase 3 report docs/reports/2026-12-12-faz-3-faz-sonu.md; Phase 3 table + notes in docs/history/faz-3.md
- Next step uses: spec loader (packages/spec/src/load.ts, schema.ts), canonical model + golden, schema summary (summary.ts, size limit 2200)
- Run: pnpm specdesk check examples/purchasing
- Decision: D-052, D-053
