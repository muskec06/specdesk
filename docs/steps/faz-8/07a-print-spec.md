# Phase 8 / 07a — Print format spec and text

**Goal:** A record's print layout is defined in the spec and can be read as text.

**Tasks**
- app.yaml `company: {name, address?, logo?}` (logo: a file under the app's `assets/`).
- View type `print` per object: `title`, `header` (key fields), `sections` (label + fields), `tables` (child table → columns), `totals`, `footer` (text, i18n); checker codes for unknown fields, columns that are not in the child table, non-table keys under `tables`.
- Default print format when none is defined: title, record name, all plain fields, child tables with their columns, money totals.
- UI model `loadPrintView` (one record, print language) and `render --text /<object>/<id>/print[/<view>]`.
- Example: purchase order print format in examples/purchasing; render goldens (EN, TR, default).

**Done when:** spec, model and render goldens green; push.

**Out of scope:** The print page and CSS (07b), PDF (08), custom HTML templates.
