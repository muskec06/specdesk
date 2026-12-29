# Phase 35 / 07 — A history that tells

**Goal:** An admin sees in the app when somebody changed the history in the database itself.

**Tasks**

- The result of the check (`db verify`) for admins: when it ran, what did not fit; run by a nightly job, a notice when it finds something.
- The History panel of a record whose chain does not fit says so.

**Done when:** a row changed by hand in PostgreSQL shows up the next morning, in a test with the clock moved.

**Out of scope:** undoing such a change.
