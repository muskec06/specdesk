# Phase 18 / 05 — Reading offline

**Goal:** Records a user has opened can be read without a network.

**Tasks**
- Opt-in per app (`app.yaml`, off by default): records stay on the device, so the app decides.
- Keep recent lists and records per user and tenant, with an age and size limit; "offline, as of
  <time>" on the screen; saving is off.
- Cleared at sign-out, on a changed user, on lost access and when the server turns it off.
- Documentation: what is on the device and for how long.

**Done when:** browser tests: read offline, sign out leaves nothing, another user sees nothing.

**Out of scope:** offline writes: they need rules for conflicts; decide after this step.
