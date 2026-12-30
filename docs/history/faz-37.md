# faz-37: handoff notes

### faz-37/01 — done (39ac9a3)

- What: `madeNames` (spec i18n.ts) gives the names an app makes itself, `i18n export`/`import` take them, IN002 counts them (`checkMadeNames`); `textEntries` also finds headings of forms, menu groups, subtitles, pattern messages; `TransitionModel.toLabel`, the text form writes `Label [name] -> State`
- For the next step: a new translatable key has to be known to `textEntries`
- Run: `npx vitest run packages/cli/src/i18n.test.ts`
- Decision: D-359
- Checked: a lift service without a label (packages/cli/fixtures/lifts) is Turkish on nine screens after one export and import
- Left out: titles of notices and texts of emails (one text for all), names of roles, texts of packages

### faz-37/02 — done (1afceb8)

- What: `footer` and `sign` of a report (spec `footerOf`; `ReportViewModel.footer/sign`; `reportPdf` keeps them with the last line of the table); `app.paper` is the paper wherever none was chosen; `renderReport` has a `Total: <group>` line for each group with a subtotal; a `list` block is headed by the label of its view; both settings in the studio
- For the next step: `footText` (ui print.ts) fills `{company.*}`; the paper is `o.paper ?? model.app.paper ?? 'A4'`
- Run: `npx vitest run packages/cli/src/report-pdf.test.ts`
- Decision: D-360
- Checked: 28 to 45 rows, with and without a total: the lines to sign always share a page with the last line of the table
- Mended: the long test of 37/01 ran out of its 20 seconds on CI (main was red from c5a76ca until this push; c5a76ca itself was pushed with three tests that expected the old words); it has 60 now
- Left out: subtotals in CSV and Excel; a paper of its own for one report

### faz-37/03 — done (909d851)

- What: `data insert`, `data update` (data-record.ts, also with `--server`), `importAtServer`, `silenceCommand` (data-server.ts); `ImportResult.unchanged`; `csvText` writes amounts by `placesOfCurrency` (cells.ts)
- For the next step: `find` (data-record.ts) knows a record by number, unique text, title, id or `@n`
- Run: `npx vitest run packages/cli/src/data-record.test.ts`
- Decision: D-361
- Checked: the script of the acceptance run works at a running server without curl; an export of three currencies read back changes nothing
- Left out: moving a database and seeding at a server; an update from the command line that changes nothing still makes a version
