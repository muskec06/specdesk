# Phase 47 / 02 — Quick to mend

**Goal:** what the pilot finds broken is in a release the same day. Needs nobody, so it may come before 03a.

**Tasks**

- What a small release (0.3.1) takes, in docs/RELEASE.md: from a fix on main to the tag, with what may go into one (no change of the
  spec language, no new platform schema without need) and what is held for 0.4.0.
- 0.3.1 itself, with what the review of phase 46 mended in imports and the roles of 01a (security); the tag is the user's.
- A fix of an older version leaves the docs online as they are, as it leaves `latest`.
- The way back: a release that turns out bad is replaced by the one before it; tried once with a database of 0.3.0.
- The actions of the workflows at versions GitHub still runs (they warn about Node 20).
- `ui-signals` counts drawings beside a full test run and then fails now and again: measure what it asks for without the clock of a busy machine.

**Done when:** the steps are written and were gone through up to the tag.

**Out of scope:** new features.
