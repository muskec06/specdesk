# Phase 26 / 01a — Sign-in in two steps: server

**Goal:** A stolen password is not enough to get in.

**Tasks**

- Time codes (RFC 6238) by our own small code, the secret stored encrypted with a key from the environment, one-time recovery codes; the API to set it up, renew the codes and turn it off.
- An admin can require it for the whole organisation or for roles; a person without it can only set it up; an admin can reset it, which is in the audit; the operator can too, in the command line.
- Guessing is limited like passwords are; a code works once; people who come through SSO are left to their provider.

**Done when:** sign-in, set-up, a recovery code, a reset and a refused second use of a code pass over HTTP.

**Out of scope:** screens (01b), passkeys, codes by text message or email.
