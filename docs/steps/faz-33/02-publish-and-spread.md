# Phase 33 / 02 — Publish and spread

**Goal:** A value sent to one server is known to every server of the database, and no table is written.

**Tasks**

- First measure batched `pg_notify` with 1,000 keys a second on real PostgreSQL, beside saves of records; if saves get slower by more than 10%, stop and write down what was found before going on.
- `POST /api/v1/_signals`: up to 1,000 `{signal, key, value, at?}` at once; checks type, `write`, the limits of the API key and its organisation. A bad value names its line and the others count. Keys of agents may not publish (D-176).
- Newest value per organisation, signal and key in memory, at most 5,000 keys for an organisation; an older `at` never replaces a newer one.
- Spread on a channel of its own, in batches below 7.5 KB every 200 ms. Every process of an app with signals listens from its start and asks the others for what they have.
- When the database goes away (faz-32/09): values already here stay and grow old, sending answers 503 `AP503`; when `LISTEN` is back after its 1 to 30 seconds, the process asks the others again for what they have.
- `GET /api/v1/_signals`: the newest values with their age, through the same rights.

**Done when:** `scripts/breaks.mjs` has a case that cuts the listening connection; two processes on one database show the same values, also one that started later; no table grows; another organisation or a role without the right gets nothing.

**Out of scope:** keeping values over a restart of all processes; history.
