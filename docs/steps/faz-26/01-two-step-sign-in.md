# Phase 26 / 01 — Sign-in in two steps

**Goal:** A stolen password is not enough to get in.

**Tasks**

- A person turns on a second step with an authenticator app: time codes (RFC 6238) by our own small code, the secret stored encrypted with a key from the environment, a QR picture without an outside service, one-time recovery codes.
- An admin can require it for the whole organisation or for roles; a person without it is led through the set-up at the next sign-in; an admin can reset it, which is in the audit.
- Guessing is limited like passwords are; a code works once; people who come through SSO are left to their provider.
- Split into a/b (server and API, then the screens) when it does not fit one session.

**Done when:** sign-in, set-up, a recovery code, a reset and a refused second use of a code pass in a browser test.

**Out of scope:** passkeys, codes by text message or email.
