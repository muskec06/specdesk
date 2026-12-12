

### 02-view-model — done (92d14d6)
- Has: packages/ui/src/model — source.ts (`DataSource`, `createHttpSource`, `SourceError`), format.ts (`formatValue`, `recordTitle`), views.ts (`navigation`, `defaultColumns`, `listView`, `formView`, `loadListView`, `loadFormView`); src/node/record-source.ts (`createRecordSource(db, model, ctx)`)
- Next step uses: `loadListView/loadFormView(source, model, object, …, {lang, roles, userId})` → print view models; examples seed for `--seed`
- Run: `pnpm -s exec vitest run --project ui`
- Decision: D-045
- Open: tests that need PGlite in packages/ui use `// @vitest-environment node` on line 2
