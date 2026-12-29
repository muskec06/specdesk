# Phase 36 / 06 — One voice of many servers

**Goal:** With several servers people get as many notices as with one.

**Tasks**

- The count of alert notices in an hour is kept in the database, not in each process.
- Signals without a record can be silenced too, for example on the page that shows them; what is silenced says so beside its value.

**Done when:** three processes on one database send twelve notices an hour at most, in a test.

**Out of scope:** other ways to tell people than mail and the app.
