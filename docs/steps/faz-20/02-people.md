# Phase 20 / 02 — People in the app

**Goal:** An admin adds a colleague without a shell.

**Tasks**
- API and a screen for the people of a tenant: list, add with roles, change roles, deactivate;
  behind a role the operator names (as the integrations screen does).
- First sign-in: a one-time link to set a password, by email when the outbox has a sender, else shown
  once to copy; the same link for a forgotten password. No password is ever shown or logged.
- Deactivating ends sessions and keys at once; the last admin cannot be removed.
- Every change is audited; the screen has a text form (`render`).

**Done when:** API tests for each rule, an e2e walk from invitation to first record, a docs page.

**Out of scope:** people of several tenants in one screen; SCIM; changes to OIDC sign-in.

Split into 02a (API and links) and 02b (screen) if it does not fit one session.
