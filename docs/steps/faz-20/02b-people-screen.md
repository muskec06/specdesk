# Phase 20 / 02b — People: the screens

**Goal:** Inviting a colleague and choosing a password happen in the app.

**Tasks**

- Screen "People" for the admin role (`/admin/people`): list with status, add with roles, change roles,
  (de)activate, new link to copy, history; phone layout; a text form (`render --text /admin/people`).
- `/set-password`: reads the link from the fragment, removes it from the address bar, shows whom it is
  for, sets the password and goes to sign-in. "Forgot password?" on the login page when
  `_brand` has `forgot`.
- Old records show the name of a deactivated person (`/_auth/members?all=true`).
- First-app tutorials use the screen instead of `admin create-user`; `scripts/ui-studio.mjs` too.

**Done when:** UI tests; an e2e walk from invitation to first record.

**Out of scope:** as in 02a.
