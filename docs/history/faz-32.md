# faz-32: handoff notes

### faz-32/01 — done (1c8c3be)

- What: `strip: <select field>` on a list, block `status: { object, field?, filter }` (default: the workflow's field); `loadStrip` (ui model/status.ts), `StatusStrip` (app/status-strip.tsx), text form, studio, both examples.
- For the next step: `loadListView` puts `strip` into the view model; colors of parts are in `app/colors.ts`; the form that adds a filter and the page editor are parts of their own (start 231.3, studio 96.1 KB).
- Run: `npx vitest run status-strip packages/spec/src/strip.test.ts`
- Decision: D-315 (a filter on the field itself does not narrow the counts).
- Open: the task names emails of pages, but the platform sends only reports by email, so there was nothing to do there; a list kept without a network has no counts.

### faz-32/02 — done (3338ce4)

- What: `cards: { title, status, number, fill: { value, of }, show }` on a list; ui model/cards.ts (`withCards`, loaded when needed), app/record-tiles.tsx (`RecordTiles`), app/cards-editor.tsx, text form, `examples/training` (sessions, seats, bookings), scripts/ui-cards.mjs (nightly).
- For the next step: a list's view model has `as: 'cards' | 'table'` and `rows[].card`; `AS` (`_as`) in the address never reaches the API.
- Run: `npx vitest run cards.test record-tiles training.test`; `node scripts/ui-cards.mjs`
- Decision: D-316 (a setting of the list, not a view type; the choice is kept in the browser).
- Fixed on the way: the demo write-limit test failed when the minute turned between two writes; its clock now stands.
- Open: the start bundle has 0.1 KB left (231.9 of 232), so the next step that adds to it moves something out first.
