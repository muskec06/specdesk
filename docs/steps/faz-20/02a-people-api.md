# Phase 20 / 02a — People: API and password links

**Goal:** An admin can add a colleague without a shell, over the API.

**Tasks**

- `/_admin/people` for the admin role: list, add with roles, change roles, deactivate, history.
- One-time password links for an invitation and a forgotten password: emailed when a sender is set, else
  shown once. No password is ever shown or logged.
- Deactivating ends sessions, keys and live streams; the last admin stays; every change is audited.

**Done when:** API tests for each rule, also on PostgreSQL; a docs page.

**Out of scope:** the screen (02b); people of several tenants in one screen; SCIM; OIDC sign-in.
