# Phase 5 / 04 — Workflow spec

**Goal:** State machines are data: states, transitions, who may run them and what they set.

**Tasks**
- Object spec `workflow:` — `field` (a select), `initial`, `transitions: { <name>: { from: [..], to, roles, label, if: <expr>, require: [fields], set: { field: <expr> }, hook: <name> } }`; `$user` and `now()` usable in `set`.
- Check codes WF001…: unknown state, unreachable state, transition from a final state, role not in permissions, `set` on a non-field, workflow field not readonly.
- Canonical model + `schema`/`explain workflow` summary (size limit kept).
- examples/purchasing: purchase_request (draft → submitted → approved/rejected → ordered) and purchase_order (draft → approved → sent → received; cancel) workflows.

**Done when:** Loader/check tests for every WF code; canonical golden updated; push.

**Out of scope:** Running transitions (05), UI (06).
