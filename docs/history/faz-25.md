# faz-25: handoff notes

### faz-25/02a — done (c0a17fa)

- What exists: core data/import.ts (`separator`, `closeField`, `commaNumbers`; options `columns` and `values`; result `suggested`, `left`, `unmatched`), `_import` also takes JSON `{ csv, columns, values }`, app/import-dialog.tsx (choices, kept in localStorage per person and object).
- For the next step: `importRows` runs in one transaction; 02b records there which records it made or changed.
- Run: `npx vitest run packages/core/src/data/import.test.ts packages/ui/src/app/import-dialog.test.tsx`
- Decision: D-259. An amount like `1.250` is refused as unclear; it was read as 1.25.
- Open: `_import` is not in the OpenAPI description; the command line and MCP take no chosen columns yet. Excel files (25/01) wait for the user's permission for a library used by the tests.
