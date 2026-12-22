# Phase 18 / 02 — Leftovers of Phase 17

**Goal:** The small open points of Phase 17 are closed.

**Tasks**
- A hook that does not await a `ctx.records` call: the call still belongs to the write, or fails
  with a located message (as `ctx.notify` does since 17/04c2).
- Child rows a hook changes are validated like the other fields.
- DV013 names the linked record and the filter with its values, not ids and `{field}`.
- The form lists only transitions of the user's roles; `render` agrees.
- The sample `note` object: an app.yaml that changes the roles does not fail on it.
- Search has no room left on a slow runner: the nightly benchmark failed once at 201 ms (target 200)
  with the same code that gave 164 ms. An A/B on one machine (18/01) showed no slower code. Make
  the search faster (D-191 names pg_trgm) rather than raise the target.

**Done when:** a test per point; CHANGELOG.

**Out of scope:** studio buttons for `color_by` and `hidden`.
