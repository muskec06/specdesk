

### 05-list-view — done (51e78eb)
- Has: ui/src/app/list.tsx (`ListPage`: FilterBar, TanStack Table, pager, skeleton/empty/error, keys); model/filters.ts (`parseFilters`, `addFilter`, `removeFilter`, `toggleSort`, `sortOf`, `pageQuery`, `operatorsFor`, `filterableFields`); components `NativeSelect`; Column has `type`; testing/fake-source.ts (`fakeSource`)
- Next step uses: ObjectPage form placeholder in app.tsx (`data-testid="page"`) → FormPage; `loadFormView`; fakeSource for tests (insert/update reject today — extend)
- Run: pnpm vitest run --project ui packages/ui/src/app
- Decision: D-048 (URL = query string, sort cycle, filter bar, keys)
- Open: link fields not filterable until the link picker (07)
