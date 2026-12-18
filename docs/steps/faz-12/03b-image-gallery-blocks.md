# Phase 12 / 03b — Image and gallery blocks

**Goal:** Pages can show pictures: app assets or the attachment fields of records.

**Tasks**
- `image`: one picture from the app's `assets/` (`src`) or from a record's attachment field
  (`object`, `field`, `filter`: the newest matching record that has a file). `alt`, `fit`
  (cover|contain), `height` (small|medium|large), optional link `to`.
- `gallery`: several pictures, either a list of assets (`images`) or the attachment field of
  up to `limit` records (each tile links to its record).
- Each block: spec check codes, text render, UI component, studio form fields, i18n.

**Done when:** both blocks appear in an example page with a text golden and a UI test; push.

**Out of scope:** the `record` block (03c), maps (needs a tile service decision), image
upload from the page, rich text editing.
