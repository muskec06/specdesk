# Phase 36 — The first hour (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-a-workflow-as-drawn](../steps/faz-36/01-a-workflow-as-drawn.md) | done | 90653b8 |
| [02-records-one-can-name](../steps/faz-36/02-records-one-can-name.md) | done | 66f5b55 |
| [03a-beside-a-running-server](../steps/faz-36/03a-beside-a-running-server.md) | done | 7d882f7 |
| [03b-live-values-on-their-record](../steps/faz-36/03b-live-values-on-their-record.md) | done | cc3117e |
| [04-filters-over-a-link](../steps/faz-36/04-filters-over-a-link.md) | done | 7764f21 |
| [05-a-report-on-paper](../steps/faz-36/05-a-report-on-paper.md) | done | 1158b66 |
| [06-one-voice-of-many-servers](../steps/faz-36/06-one-voice-of-many-servers.md) | done | ae1b27c |
| [07-phase-36-close](../steps/faz-36/07-phase-36-close.md) | done | 1268d1b |

## Handoff notes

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

### faz-36/04 — done (7785139, 7764f21)

- What exists: `linkFilterField` (spec `far.ts`), `parseQuery(…, over)` with the caller's objects, `overLink` in `records.ts` (lists and aggregates), `farFilterFields` (ui `model/filters.ts`) for the filter bar, `checkQuery(…, objects)` for views and blocks.
- For the next step: `parseQuery` without `objects` knows fields of the record only (reminders, offers of forms, link filters); `runReport` takes `objects` last.
- Run: `npx vitest run packages/ui/src/node/far-filter.test.ts` (each bar, cell and row against the count of its list, for three roles)
- Decision: D-355. 100,000 faults of 5,000 machines on PostgreSQL: 1–62 ms, an index on the linked field changes little.
- Fixed on the way: Add filter of a yes/no field did nothing until the choice was changed.
- Open: a filter of a page cannot name a field over a link (`on: { fault: machine.hall }`); groups over two links lead nowhere.

### faz-36/05 — done (1158b66)

- What exists: `reportPdf`, `reportPaper` (ui `node/report-pdf.ts`), `reportChart` (`node/report-chart.ts`, all six charts), `filterText` (`model/filter-text.ts`, also the chips of the filter bar), `drawCompany`, `drawFoot`, `companyLogo` (`node/pdf.ts`).
- For the next step: `ReportFile` of the server takes `{ format, lang, paper }`; `report_mails.format` is `xlsx` or `pdf`, platform schema 38.
- Run: `npx vitest run packages/cli/src/report-pdf.test.ts` (reads the PDF back: the same numbers as the text of the screen, in both languages); to look at one: `specdesk render examples/purchasing /purchase_order/views/spend --pdf out.pdf`
- Decision: D-356 (upright, across the page, smaller, then in parts; all filters named).
- Fixed on the way: a demo refused the Excel file of a report.
- Open: the page and the emails give A4; Letter only by the API (`paper=Letter`) and the command line.

### faz-36/06 — done (ae1b27c)

- There is: `sd_core.signal_notices` (schema 39): notices of an alert counted for all servers, in the transaction that tells (`turn` in core `live/alerts.ts`)
- There is: a signal without `of` is silenced key by key: `createSignalSilence().keys/setKeys`, table `signal_key_silence`, `GET /_silences`, `PUT /_silences/<signal>`, `useKeySilence` on figures, bars and lines, words in `render --text`
- Next step uses: nothing of it; 07 closes the phase
- Run: `npx vitest run --project node packages/core/src/live/alerts.test.ts`
- Decision: D-357. The rule of D-343 stays, so a first hour of a source gone mad has up to 23 notices (twelve at once, then one in five minutes); every later hour has twelve. Three servers on PostgreSQL told 35 in two hours, one server 35
- Open: bars silence all keys they show, one of them only by a figure or the API; a block about records says nothing of a silence, their page does

### faz-36/07 — done (1268d1b)

- What: eval task `repairs`, acceptance run (a lift service) and security review with their fixes (`long-text.ts` for PDFs, `readableNotices` for signals without `of`, limits of keys in `/_silences`, `exportFromServer`), report, steps of phase 37
- For the next step: 37/01 begins at `i18n export` (packages/cli); the acceptance run is told in packages/evals/results/README.md
- Run: `npx vitest run packages/ui/src/node/pdf.test.ts packages/cli/src/data-server.test.ts packages/server/src/silence.test.ts`
- Decision: D-358 (long texts on paper)
- Checked: the gate; `scripts/breaks.mjs` not run again, no storage changed since 36/06
- Open: the eval was not run again with the changed texts of `schema`

### faz-36/05 — done (1158b66)

- What exists: `reportPdf`, `reportPaper` (ui `node/report-pdf.ts`), `reportChart` (`node/report-chart.ts`, all six charts), `filterText` (`model/filter-text.ts`, also the chips of the filter bar), `drawCompany`, `drawFoot`, `companyLogo` (`node/pdf.ts`).
- For the next step: `ReportFile` of the server takes `{ format, lang, paper }`; `report_mails.format` is `xlsx` or `pdf`, platform schema 38.
- Run: `npx vitest run packages/cli/src/report-pdf.test.ts` (reads the PDF back: the same numbers as the text of the screen, in both languages); to look at one: `specdesk render examples/purchasing /purchase_order/views/spend --pdf out.pdf`
- Decision: D-356 (upright, across the page, smaller, then in parts; all filters named).
- Fixed on the way: a demo refused the Excel file of a report.
- Open: the page and the emails give A4; Letter only by the API (`paper=Letter`) and the command line.

### faz-36/06 — done (ae1b27c)

- There is: `sd_core.signal_notices` (schema 39): notices of an alert counted for all servers, in the transaction that tells (`turn` in core `live/alerts.ts`)
- There is: a signal without `of` is silenced key by key: `createSignalSilence().keys/setKeys`, table `signal_key_silence`, `GET /_silences`, `PUT /_silences/<signal>`, `useKeySilence` on figures, bars and lines, words in `render --text`
- Next step uses: nothing of it; 07 closes the phase
- Run: `npx vitest run --project node packages/core/src/live/alerts.test.ts`
- Decision: D-357. The rule of D-343 stays, so a first hour of a source gone mad has up to 23 notices (twelve at once, then one in five minutes); every later hour has twelve. Three servers on PostgreSQL told 35 in two hours, one server 35
- Open: bars silence all keys they show, one of them only by a figure or the API; a block about records says nothing of a silence, their page does

### faz-36/07 — done (1268d1b)

- What: eval task `repairs`, acceptance run (a lift service) and security review with their fixes (`long-text.ts` for PDFs, `readableNotices` for signals without `of`, limits of keys in `/_silences`, `exportFromServer`), report, steps of phase 37
- For the next step: 37/01 begins at `i18n export` (packages/cli); the acceptance run is told in packages/evals/results/README.md
- Run: `npx vitest run packages/ui/src/node/pdf.test.ts packages/cli/src/data-server.test.ts packages/server/src/silence.test.ts`
- Decision: D-358 (long texts on paper)
- Checked: the gate; `scripts/breaks.mjs` not run again, no storage changed since 36/06
- Open: the eval was not run again with the changed texts of `schema`
