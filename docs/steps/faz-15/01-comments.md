# Phase 15 / 01 — Comments and mentions

**Goal:** People discuss a record on the record itself.

**Tasks**
- Platform table `sd_core.comments` (tenant, object, record, author, body, created/edited,
  deleted), platform schema 8 with its upgrade and the CHANGELOG row.
- API: list, add, edit own, delete own (admins any), under `/api/v1/:object/:id/_comments`;
  read needs read on the record. Errors with codes in reference-codes.
- `@email` mentions notify the mentioned member (inbox, and email through the outbox when on);
  a mention of someone who cannot read the record is refused with a hint.
- Spec opt-out per object (`comments: false`); on by default.
- UI: a comments panel on the record form (keyboard, empty/loading/error states, i18n TR + EN);
  `render --text` shows it.

**Done when:** API, notification and UI tests pass; render text shows comments; docs page.

**Out of scope:** Assignments, timeline, live updates, rich text and attachments in comments.
