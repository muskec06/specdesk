# faz-31: handoff notes

### faz-31/01 — done (981a3d7)

- What: `specdesk scaffold app|object --from-db <address|VARIABLE> [--schema] [--tables] [--dry-run]`; `readCatalogue` (core data/catalogue.ts), `objectsOf` (data/from-tables.ts: names, types, options, limits, rows of a record), `readSource` (db/read-only.ts: one read-only transaction, never tells the address), cli scaffold-db.ts.
- For the next step: `SourceField.column` and `SourceObject.table` say where a field comes from; sample database in packages/cli/fixtures/old-shop.sql (12 tables).
- Run: `npx vitest run packages/cli/src/scaffold-db.test.ts packages/core/src/data/from-tables.test.ts`
- Decision: D-302.
- Open: `created_at` of old rows is not taken over; views are not read; agents have no tool for it. `copies.test.ts` was not in the nightly on PostgreSQL as 29/05 said; it is now.
