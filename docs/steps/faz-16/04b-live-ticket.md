# Phase 16 / 04b — Live updates with token auth

**Goal:** Clients that sign in with a bearer token (API keys, OIDC tokens) get live updates.

**Tasks**
- A short-lived stream ticket from `POST /_live/ticket`, passed in the EventSource URL
  (`/_live?ticket=`); single user, tenant and app, expires within a minute, never logged.
- The HTTP source asks for a ticket when it has a token; cookie sessions are unchanged.

**Done when:** tests for ticket use, expiry and wrong tenant pass; docs.

**Out of scope:** agents writing without approval (D-176).
