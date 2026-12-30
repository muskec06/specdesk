# faz-37: handoff notes

### faz-37/01 — done (39ac9a3)

- What: `madeNames` (spec i18n.ts) gives the names an app makes itself, `i18n export`/`import` take them, IN002 counts them (`checkMadeNames`); `textEntries` also finds headings of forms, menu groups, subtitles, pattern messages; `TransitionModel.toLabel`, the text form writes `Label [name] -> State`
- For the next step: a new translatable key has to be known to `textEntries`
- Run: `npx vitest run packages/cli/src/i18n.test.ts`
- Decision: D-359
- Checked: a lift service without a label (packages/cli/fixtures/lifts) is Turkish on nine screens after one export and import
- Left out: titles of notices and texts of emails (one text for all), names of roles, texts of packages
