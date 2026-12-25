# Phase 28 / 01a — Messages by themselves

**Goal:** A customer hears about a record without somebody pressing "Send".

**Tasks**

- `emails` on an object: on a new record, after a transition or around a date, to an address field, with a
  text of its own and the PDF of a print view, through the outbox with its retries.
- Limits against mistakes: an admin reads and turns each on (`/admin/emails`), a changed one stops, a cap
  per hour, what was sent is in the activity.
- `schema` and `schema workflow` say it.

**Done when:** a confirmed booking of a training app writes to the attendee, once.

**Out of scope:** the studio, evals (01b), newsletters, SMS.
