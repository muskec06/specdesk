# Phase 15 / 01b — Comments in the UI

**Goal:** Comments are part of the record form.

**Tasks**
- A comments panel on the record form (not on new records; hidden for `comments: false`):
  list oldest first, add with Ctrl+Enter, edit and delete own (delete with confirmation),
  `@` completion of members who may read the record, mentions shown as names.
- Empty, loading and error states; keyboard reachable; i18n TR + EN.
- `render --text` prints the comments of a record (sample data has none: say so in one line).
- The UI source gets `comments`, `addComment`, `editComment`, `deleteComment`; a members
  lookup for `@` completion (members who may read the record).

**Done when:** text render and component tests pass; ui-visual and smoke stay green; docs.

**Out of scope:** Assignments, timeline, live updates, rich text and attachments.
