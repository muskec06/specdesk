# Phase 21 / 04 — Forms for people without an account

**Goal:** A customer can send a request without signing in.

**Tasks**

- `forms:` in the spec: an object, the fields asked, a thank-you text; served at `/f/<name>`, off unless named.
- Writes as a role made for it, so only the listed fields and nothing readable back; hooks and checks run as always.
- Against misuse: a rate limit per address, a hidden trap field, size limits for files, no answer that tells whether a record exists.
- A security look at the finished step (code-review with the threat list); docs with what is and is not protected.

**Done when:** the helpdesk takes a ticket from a browser that is not signed in; tests cover every point of the misuse list. Split into 04a (spec, server) and 04b (screen, studio) if it does not fit.

**Out of scope:** captchas or other outside services (would need the user); editing after sending.
