# Phase 4 / 02 — Configured list and form views

**Goal:** Lists and forms follow their view spec; D-043 defaults stay when no view exists.

**Tasks**
- List view: columns, default sort and filters (query language), page size; view switcher tabs on the object page; routes `/<object>/views/<name>`.
- Form view: sections, columns (1–3), tabs, field order; `depends_on` (show/require a field when another field matches) in the view model.
- Menu from `_app.yaml` (groups, order, labels, icons by name); falls back to D-043 navigation.
- `render --text` prints configured views (same view models); goldens for purchasing views.

**Done when:** jsdom tests for columns/sort/sections/tabs/depends_on and menu; text goldens; push.

**Out of scope:** Saved filters, bulk actions (03).
