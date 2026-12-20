# Phase 15 / 01a — Comments and mentions: data and API

**Goal:** People discuss a record on the record itself.

**Tasks**
- Platform table `sd_core.comments` (tenant, object, record, author, body, created/edited,
  deleted), platform schema 8 with its upgrade and the CHANGELOG row.
- API: list, add, edit own, delete own (a role that may delete the record deletes any), under `/api/v1/:object/:id/_comments`;
  read needs read on the record. Errors with codes in reference-codes.
- `@email` mentions notify the mentioned member (inbox, and email through the outbox when on);
  a mention of someone who cannot read the record is refused with a hint.
- Spec opt-out per object (`comments: false`); on by default.
- OpenAPI paths and a docs page (docs/site/comments.md).

Split from 01 (too large for one session): the UI is 01b.

**Done when:** core and API tests (mentions, permissions, edit/delete rules) pass; docs page.

**Out of scope:** The UI (01b); assignments, timeline, live updates, rich text and attachments.
