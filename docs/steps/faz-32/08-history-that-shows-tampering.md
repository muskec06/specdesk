# Phase 32 / 08 — A history that shows tampering

**Goal:** It shows when somebody changed the history in the database itself.

**Tasks**

- Each entry of the history carries a hash over itself and the entry before, per tenant and record; upgrade gives old entries theirs once.
- `specdesk db verify` names the first entry that does not fit; the record's history says so as well. What erasing personal data does to it is decided first and written down.

**Done when:** changing, removing or swapping an entry by SQL is found, erasing by the platform is not reported, and saving costs at most 5% more.

**Out of scope:** signing by an outside service.
