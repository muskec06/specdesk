# Phase 2 / 02 — Role and row permissions

**Goal:** The record service enforces the spec's permissions (D-030).

**Tasks**
- Spec: permission value may be a map `{ ops: [read, update], only: own }`; `own` = `created_by` is the current user. Shorthands stay valid. Schema summary and SD codes updated.
- `can(model, ctx, object, op)` and a row filter added to get/list/update/remove; insert checks `create`.
- Child rows follow the parent's permission; readonly/system writes keep `{ system: true }`.
- Errors `object PE001 role(s) X cannot <op>` with hint; not-own rows look "not found" (no existence leak).
- examples/purchasing: requester sees only own requests.

**Done when:** Permission matrix tests (role × op × own) green; push.

**Out of scope:** Field-level permissions, sharing rules.
