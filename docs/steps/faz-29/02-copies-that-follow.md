# Phase 29 / 02 — Copies that follow

**Goal:** A copied value stays right when the linked record changes, where the app wants that.

**Tasks**

- `fetch: {from: session.course.name, live: true}` or a like form: worked out again when the source or a link on the way changes, in the same transaction, as counts are (D-279). Without it a copy stays what it was, as a price must.
- Filled for the records that are there when the field is new, and by an action like `recount`.
- A closed (locked) record and who may read the source: decide and write down; the personal mark follows as in SD052.
- The studio and the reference say which of the two kinds a field is.

**Done when:** renaming a course renames it on its sessions and bookings without a hook, also with 10 000 of them within the time of one request or as a job.

**Out of scope:** copies over more than two links.

**Done as (D-284):** `live: true` beside `fetch` instead of a map, so that a copy starts to follow with one line. There is no
action to work it out by hand: the migration fills it, and every save keeps it right.
