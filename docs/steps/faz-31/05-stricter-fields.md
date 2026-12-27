# Phase 31 / 05 — A pattern, and fields unique together

**Goal:** Two rules that still need a hook become a line.

**Tasks**

- `pattern: '[A-Z]{2}-\d{4}'` with a message on a text; checked while typing, on every way in and in imports; a pattern that can take forever is refused by `check`.
- `unique: [[room, starts_at]]` on an object: an index with the tenant; `db plan` counts the records in the way; the message stands at a field.

**Done when:** both hold under two writers at once on PostgreSQL, and `check` names a wrong one by its line.

**Out of scope:** rules over other objects.
