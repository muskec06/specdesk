# Phase 33 / 01 — Signals in the spec

**Goal:** An app says which values come from outside and change often, without a table for them.

**Tasks**

- `signals:` in the app's files, each with `type` (int, decimal, bool, select, text of at most 200 characters), `unit`, `label`, `read` and `write` (roles), `stale_after` (default 1m), `every` (at most one update per key in that time, default 1s, not below 250ms) and `sample`.
- `of: <object>`: the key is a record of that object and its row rules hold. Without it the key is a short free text and only the roles count.
- First make room: the schema text of views has 4 bytes left of 5195 and the studio bundle 1.0 KB of 100 (faz-32/10). The words and the editor of signals go into parts of their own.
- Codes with a hint each: unknown role or object, a name taken by an object, a signal nobody reads or writes, a bad time. `describe`, schema text, `specdesk check`, docs reference.

**Done when:** a wrong signal gets a `file:line code message`, and a role that may not read one does not find it in its model.

**Out of scope:** sending and showing values; formulas over signals.
