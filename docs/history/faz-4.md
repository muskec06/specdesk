# Phase 4 — history

Old handoff notes moved out of STATUS.md.

### 01-view-spec — done (b632bee)
- Has: packages/spec/src/views.ts (`parseViews`, `objectFields`, VIEW_SCHEMAS, BLOCK_SCHEMAS, VIEW_TYPES); model.ts ViewDef (list/form/kanban/calendar/master_detail), MenuGroup, PageDef, Block; SpecModel.views/menu/pages (optional); codes VW001–VW007; `specdesk schema views` (`viewsSummary`); fixtures spec/fixtures/views, views-errors; examples/purchasing/views (purchase_order list/form/board, _app.yaml menu)
- Next step uses: `model.views` (find by object+name), FormViewDef.layout/rules, ListViewDef.columns/sort/filter/page_size, `model.menu`; views.ts in ui (`navigation`, `listView`, `formView`)
- Run: pnpm specdesk check examples/purchasing
- Decision: D-054; D-008 moved to docs/history/decisions-archive.md (60-line rule)
