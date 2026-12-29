# faz-36: handoff notes

### faz-36/01 — done (90653b8)

- What: `parseFlow` (spec flow.ts, also in spec/browser) reads `draft > send:sent > accept:accepted | decline:declined`; `scaffold workflow`, MCP `scaffold` and the studio (`newWorkflowOps(field, states, default, drawn)`) take it
- For the next step: nothing depends on it
- Run: `npx vitest run packages/spec/src/flow.test.ts packages/cli/src/scaffold.test.ts packages/ui/src/app/access-editor.test.tsx`
- Decision: D-353
- Checked: the bakery's orders come from one line, in a test

### faz-36/02 — done (66f5b55)

- What: `db number <dir> <object>` (core data/number.ts: `numberRecords`, `countUnnumbered`); a title stands for a record in `data transition`/`attach` (`find` in cli data-record.ts); `FormViewModel.number` beside the title; changes of `record_name` in the history
- For the next step: `find(at, def, ref)` and `atServer` are exported for other commands
- Run: `npx vitest run packages/cli/src/number.test.ts packages/cli/src/data-record.test.ts`
- Decision: D-354
- Left out: `id` as a column of CSV (JSON has it), and "—" for a missing number in lists, which still show the id until `db number` ran
- Tests of the node project may take 20 s: under two shards beside each other some took more than 5

### faz-36/03a — done (7d882f7)

- What: `data export --server`, `data send <dir> <signal> <record> <value> --server` (cli data-server.ts)
- For the next step: 03b shows the live values on the page of their record; `signalsOf` in cli render.ts asks a server for them, `readings` in ui signal-values.ts words them
- Run: `npx vitest run packages/cli/src/data-record.test.ts`
- Decision: none; import and seed stay at the database

### faz-36/03b — done (cc3117e)

- What: the page of a record shows its live values (ui model/record-signals.ts: `recordReadings`, `loadRecordSignals`; app/record-signals.tsx), in `render --text` too (`FormViewModel.signals`)
- For the next step: nothing depends on it
- Run: `npx vitest run packages/ui/src/app/record-signals.test.tsx packages/cli/src/data-record.test.ts`
- Decision: none; the text of a page beside a database says nothing of live values, it does not know them
- Left out: admin screens as text at a server
- Note: the order of the exports in ui/node/index.ts matters: a model that reads views.ts too early stops the CLI, which only `node bin/specdesk.js` shows
