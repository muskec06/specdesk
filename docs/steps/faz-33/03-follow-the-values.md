# Phase 33 / 03 — Follow the values

**Goal:** A screen hears only the values it shows, at the pace it can take.

**Tasks**

- `GET /_live?watch=<signal>[:<key>],…` (at most 200 entries; a signal without a key means all the reader may see): the newest values first, then `signal` events, each with several values. The stream of today stays as it is without `watch`.
- Another screen opens a new stream and closes the old one when the new one is there. This needs no memory shared by servers and leaves no gap; it is no reason to load everything again.
- A client that reads slowly gets the newest value of a key, never a queue: look at `write()` and `drain`, for the events of today too.
- Rights are checked at the start and with every heartbeat, row rules of `of` too; signing out ends it.
- The web app: one stream per tab, in a part loaded only by apps with signals; a ticket works as before.

**Done when:** a client that does not read for a minute leaves the server's memory flat and then has the newest values; a role taken away ends them within a heartbeat.

**Out of scope:** WebSocket; sending from the browser.
