# Phase 40 / 01 — Rules that know the week

**Goal:** a surcharge at weekends and a refusal while something is overdue need no code.

**Why:** both took a hook in the acceptance run of the music school (phase 39): expressions have no weekday, and a count (`counts`) takes
no `$today` in its filter.

**Tasks**

- Expressions: `weekday(date)` (1 Monday to 7 Sunday) and `month(date)`, `year(date)`, checked and worked out the same in the browser and
  on the server; an empty date gives an empty number.
- Decide how a rule asks about other records at the day of the write: `$today` in the filter of a refusal that is worked out when the
  record is saved, not a stored count that would be wrong tomorrow. If a stored count is the only way, say so in the message and stop.
- Docs, `schema`, the replay of `tool-loans` without the hook of the refusal.

**Done when:** the music school is an app without hooks, and a test holds it.

**Out of scope:** opening hours and holidays (they are records of the app); weeks that begin on Sunday.
