# Phase 12 / 04a — Custom component blocks

**Goal:** When the built-in blocks are not enough, an app adds its own page block without
forking the UI, the way hooks add logic.

**Tasks**
- Contract: `components/<name>.ts` (Node-loadable, no JSX) exports `props` (an object
  literal of type strings: `string`, `number`, `boolean`, `object`, `?` for optional),
  `text(props, data, ctx)` and optionally `data(props)` → `{object, query}`;
  `components/<name>.tsx` default-exports the React view.
- A page block `{component: {name, props, label, span, ...}}`; `check` reports a missing
  component, missing exports and bad props (CM codes) with file:line.
- Components get data only through the app's data source (`data(props)` → a list query
  the user may read).
- `render --text` prints the component's `text`; the UI renders a registered view, or the
  text when no view is loaded.
- Example component in purchasing with a text golden and a UI test of its view.

**Done when:** the example renders as text and in the UI test, `check` catches bad props; push.

**Out of scope:** field widgets (04b), bundling views into the served UI, scaffold and docs
page (04c).
