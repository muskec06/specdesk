# Phase 37 — To the last mile (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-every-word](../steps/faz-37/01-every-word.md) | done | 39ac9a3 |
| [02-a-report-to-sign](../steps/faz-37/02-a-report-to-sign.md) | done | 1afceb8 |
| [03-records-at-a-server](../steps/faz-37/03-records-at-a-server.md) | done | 909d851 |
| [04-pages-by-any-field](../steps/faz-37/04-pages-by-any-field.md) | done | 311cdba |
| [05-a-workflow-drawn-again](../steps/faz-37/05-a-workflow-drawn-again.md) | done | ac646fb |
| [06-silence-one-of-many](../steps/faz-37/06-silence-one-of-many.md) | done | 72969a8 |
| [07-phase-37-close](../steps/faz-37/07-phase-37-close.md) | done | 000e1a8 |

## Handoff notes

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

### faz-37/04 — done (f115bbb)

- What: page filters read paths over links and texts: `pageFilter` (spec views.ts, kind `value`), `withValues` (ui page-filters.ts: the values the reader finds, 50 at most), studio offers them where a chart groups by them.
- `$week|$month|$quarter|$year` with whole periods (`$month-1`): `timeParts`, `resolveValue` (spec filter.ts), words by `dynamicText`, in the condition editor of the studio.
- Filters over two links: `linkFilterField` returns `links`; reports, heat maps and picks lead to the records of every group.
- For the next step: nothing here is needed by 05 (a workflow drawn again).
- Run: `npx vitest run packages/ui/src/node/page-filter-far.test.ts`
- Decision: D-362 (changes D-355).
- Open: a page asks for the values of a text filter each time it loads; a text to start with is set in the file, not in the studio.

### faz-37/05 — done (ac646fb)

- What: `redrawWorkflow`, `workflowLine` (spec redraw.ts): the line of a workflow, and what another line changes, as patch ops and in words (added, changed, gone).
- `scaffold workflow <dir> <object>` prints the line of a workflow that is there; with `--states` it changes it (`redraw` in cli scaffold.ts), over MCP too. The studio has the line above the transitions (`Redraw` in access-editor.tsx, `redrawOps`).
- MG014: records with an option that goes are counted (`countLeft`, core migrate/left.ts) by `db plan` and `db apply`, for every select.
- For the next step: nothing here is needed by 06 (silence one of many).
- Run: `npx vitest run packages/spec/src/redraw.test.ts packages/core/src/migrate/left.test.ts packages/cli/src/scaffold.test.ts`
- Decision: D-363 (extends D-353).
- Open: views, emails and pages that name a state that goes are reported by `check`, not changed; options that go from a multiselect are still refused by the database without a number.

### faz-37/06 — done (72969a8)

- What: bars of a signal without `of` silence one key or all: `SilenceMenu` takes `keys`, `DropdownMenu` takes items with `items` (a menu in a menu; long ones scroll).
- `GET /_silences` lists silenced records of signals with `of` too (`ofRecords` in core live/silence.ts), for who may read them; `keySilence` (ui model/silence.ts) puts them in words for every block, `fillSilence` for the text form.
- A key without a value: `keysThere`; `KeyInput` in the page editor offers them, `render --text` names them, `check` names keys of other blocks.
- For the next step: 07 is the acceptance of the phase and the plan of phase 38 (docs/steps/faz-38 is written; look at it again).
- Run: `npx vitest run packages/ui/src/node/silence-text.test.ts packages/ui/src/app/silence.test.tsx packages/server/src/silence.test.ts`
- Decision: D-364 (extends D-357).
- Open: the start package has 2.5 KB left of its 240; a row of a menu in a menu is tried with a mouse only in scripts/ui-signals.mjs, not in jsdom.

### faz-37/07 — done (000e1a8)

- What: eval `orders-again` (packages/evals/tasks, app `orders-start`: an app in use is changed), `repairs` run again; an acceptance run with greenhouses; a review of the phase with its fixes.
- Mended: a studio is told values of its own tenant only (`countLeft`, `applyMigration` take `tenantId`), an import sees what a hook changes out of the importer's sight (`changedSince`), `/_silences` counts only what the caller sees, no control characters or passwords of an address in the terminal.
- Texts: WF001 names the key, `objects` shows all of a step, a redrawn workflow says which steps have no roles, filters say `from` or `at least`.
- For the next step: phase 38 has seven steps now; 05 (no word of the other language) and 06 (records that follow a change) come from the acceptance run.
- Run: `npx vitest run packages/core/src/data/import-hook.test.ts packages/core/src/migrate/left.test.ts packages/server/src/silence.test.ts`
- Decision: D-365.
- Open: the changed texts were not run again with a model.

### faz-37/05 — done (ac646fb)

- What: `redrawWorkflow`, `workflowLine` (spec redraw.ts): the line of a workflow, and what another line changes, as patch ops and in words (added, changed, gone).
- `scaffold workflow <dir> <object>` prints the line of a workflow that is there; with `--states` it changes it (`redraw` in cli scaffold.ts), over MCP too. The studio has the line above the transitions (`Redraw` in access-editor.tsx, `redrawOps`).
- MG014: records with an option that goes are counted (`countLeft`, core migrate/left.ts) by `db plan` and `db apply`, for every select.
- For the next step: nothing here is needed by 06 (silence one of many).
- Run: `npx vitest run packages/spec/src/redraw.test.ts packages/core/src/migrate/left.test.ts packages/cli/src/scaffold.test.ts`
- Decision: D-363 (extends D-353).
- Open: views, emails and pages that name a state that goes are reported by `check`, not changed; options that go from a multiselect are still refused by the database without a number.

### faz-37/06 — done (72969a8)

- What: bars of a signal without `of` silence one key or all: `SilenceMenu` takes `keys`, `DropdownMenu` takes items with `items` (a menu in a menu; long ones scroll).
- `GET /_silences` lists silenced records of signals with `of` too (`ofRecords` in core live/silence.ts), for who may read them; `keySilence` (ui model/silence.ts) puts them in words for every block, `fillSilence` for the text form.
- A key without a value: `keysThere`; `KeyInput` in the page editor offers them, `render --text` names them, `check` names keys of other blocks.
- For the next step: 07 is the acceptance of the phase and the plan of phase 38 (docs/steps/faz-38 is written; look at it again).
- Run: `npx vitest run packages/ui/src/node/silence-text.test.ts packages/ui/src/app/silence.test.tsx packages/server/src/silence.test.ts`
- Decision: D-364 (extends D-357).
- Open: the start package has 2.5 KB left of its 240; a row of a menu in a menu is tried with a mouse only in scripts/ui-signals.mjs, not in jsdom.

### faz-37/07 — done (000e1a8)

- What: eval `orders-again` (packages/evals/tasks, app `orders-start`: an app in use is changed), `repairs` run again; an acceptance run with greenhouses; a review of the phase with its fixes.
- Mended: a studio is told values of its own tenant only (`countLeft`, `applyMigration` take `tenantId`), an import sees what a hook changes out of the importer's sight (`changedSince`), `/_silences` counts only what the caller sees, no control characters or passwords of an address in the terminal.
- Texts: WF001 names the key, `objects` shows all of a step, a redrawn workflow says which steps have no roles, filters say `from` or `at least`.
- For the next step: phase 38 has seven steps now; 05 (no word of the other language) and 06 (records that follow a change) come from the acceptance run.
- Run: `npx vitest run packages/core/src/data/import-hook.test.ts packages/core/src/migrate/left.test.ts packages/server/src/silence.test.ts`
- Decision: D-365.
- Open: the changed texts were not run again with a model.
