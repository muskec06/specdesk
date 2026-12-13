# Phase 7 / 04a — View editor: list views and preview

**Goal:** Edit list views and see the screen before saving.

**Tasks**
- Views of an object from `views/<object>.yaml`: list them, add a list view, remove one.
- List view: columns (pick from the object's fields, order), sort (field + direction), filter (query text), page size.
- Preview: `POST /_studio/preview {path, ops, route}` renders the screen with the unsaved text and sample data (`render --text`, D-095); the editor shows it next to the form.
- Check results inline; Save writes through the studio API.

**Done when:** Tests: a column change shows in the preview before save and in the file after save; push.

**Out of scope:** Form and kanban views (04b), graphical preview with the React components.
