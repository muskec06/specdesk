# Phase 8 / 02 — Attachments in the UI

**Goal:** People upload, see and replace files from forms and lists.

**Tasks**
- Form widget: drop zone + file button, progress, file name/size, replace and remove; image fields show a preview.
- List and kanban: small thumbnail for image attachments, file name otherwise.
- `render --text` shows `name (size)` for attachments; i18n TR + EN for every new text.
- Studio object editor shows `accept` and `max_size` in the field settings.
- Tests: component tests with the fake source (upload, replace, error message), render golden.

**Done when:** UI tests and goldens green; ui-smoke uploads an image on the item form; push.

**Out of scope:** Multiple files per field, document versioning.
