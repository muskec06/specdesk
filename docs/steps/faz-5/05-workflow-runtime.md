# Phase 5 / 05 — Workflow runtime

**Goal:** Transitions run on the server with permissions, conditions, required fields and audit.

**Tasks**
- core `transition(ctx, object, id, name, version)`: from-state, roles (plus row rules), `if`, `require`, `set`, hook, then save with version check; audit entry `transition <name>`.
- The workflow field changes only through transitions (DV code on direct writes); `initial` on insert.
- API `POST /<object>/<id>/_transition/<name>` + `GET …/_transitions` (allowed now for this user, with reasons for disabled ones); OpenAPI.
- Text: `render --text` form actions list allowed transitions.

**Done when:** Core + API tests (wrong state, wrong role, failed condition, missing field, conflict); push.

**Out of scope:** UI buttons (06), notifications (07).
