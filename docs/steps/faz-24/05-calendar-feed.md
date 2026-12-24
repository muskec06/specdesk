# Phase 24 / 05 — One's calendar elsewhere

**Goal:** Dates of the app show in the calendar people already use.

**Tasks**

- A person makes an address for a calendar view (.ics) that a calendar program can subscribe to; it carries that person's rights, can be read only, and is taken back in one step.
- The address is a secret: kept as a hash, limited in calls, never in logs; an expired account or lost role empties the feed.
- Whole days and times in the app's time zone; stable ids so that a moved date moves the entry.

**Done when:** a parser reads the feed in a test; rights and taking back are tested.

**Out of scope:** writing back from the calendar; connecting to a provider's account.
