# faz-32: handoff notes

### faz-32/01 — done (1c8c3be)

- What: `strip: <select field>` on a list, block `status: { object, field?, filter }` (default: the workflow's field); `loadStrip` (ui model/status.ts), `StatusStrip` (app/status-strip.tsx), text form, studio, both examples.
- For the next step: `loadListView` puts `strip` into the view model; colors of parts are in `app/colors.ts`; the form that adds a filter and the page editor are parts of their own (start 231.3, studio 96.1 KB).
- Run: `npx vitest run status-strip packages/spec/src/strip.test.ts`
- Decision: D-315 (a filter on the field itself does not narrow the counts).
- Open: the task names emails of pages, but the platform sends only reports by email, so there was nothing to do there; a list kept without a network has no counts.
