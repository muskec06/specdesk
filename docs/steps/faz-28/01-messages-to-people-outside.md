# Phase 28 / 01 — Messages to people outside

**Goal:** A customer hears about a record without somebody pressing "Send".

**Tasks**

- A transition, a reminder or a new record sends an email by itself to an address field of the record
  (text of its own, a PDF when the app has a print for it), through the outbox with its retries.
- Limits against mistakes: an admin turns it on, a cap per hour, what was sent is in the activity.
- `schema workflow` says it in one line; an eval task (both models missed it in faz-27/05).

**Done when:** a confirmed booking of the training app writes to the attendee, once.

**Out of scope:** newsletters, SMS.
