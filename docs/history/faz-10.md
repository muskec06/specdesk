# Phase 10 — history

Old handoff notes moved out of STATUS.md.

### 01-report-child-rows — done (df5224b)
- What exists: spec views.ts checkReport widens fields with `<table>.<field>` (FieldInfo.sub, VW009 one table / not a table); core records.aggregate joins child table (sd_c) to parent (sd_p); report.ts reportDef() for dotted runtime filters; query.ts accepts dotted filter keys; ui model/report.ts reportField(), drill-down keeps parent filters only.
- Next step uses: same report path; measures stay `fn:field` strings (02 adds conditions).
- Run: pnpm specdesk render --text examples/purchasing /purchase_order/views/items_bought
- Decision: D-133 (dotted names, no `source` key; count counts child rows).
- Open: studio report editor does not offer child fields in its pickers yet; list pages cannot filter by child rows.
