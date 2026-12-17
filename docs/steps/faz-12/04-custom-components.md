# Phase 12 / 04 — Custom UI components

**Goal:** When the built-in blocks are not enough, an app adds its own component without forking the UI, the way hooks add logic.

**Tasks**
- `components/<name>.tsx` in the app: a React component with a typed props schema and a required `text(props, data)` function so `render --text` still works.
- Used by name: a page block `{component: {name, props}}` and a field widget `widget: <name>` on forms and lists.
- Components get data only through the app's data source (same permissions); no direct network or storage access.
- Built with the app (Vite) at `serve` start and by `specdesk build`; check reports missing components, bad props (CM codes).
- A scaffold `specdesk scaffold component <name>` and a docs page with one worked example.

**Done when:** an example component (e.g. a status timeline field widget) renders in the UI and as text, is checked by `check` and tested; split into 04a/04b if the build part does not fit one session; push.

**Out of scope:** A component marketplace, components from other origins at run time.
