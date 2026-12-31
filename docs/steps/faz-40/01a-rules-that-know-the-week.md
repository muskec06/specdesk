# Phase 40 / 01a — Rules that know the week

**Goal:** a surcharge at weekends needs no code.

**Why:** it took a hook in the acceptance run of the music school (phase 39): expressions had no weekday.

**Tasks**

- Expressions: `weekday(date)` (1 Monday to 7 Sunday), `month(date)` and `year(date)`, checked and worked out the same in the browser and
  on the server; a time counts as its day in the app; an empty date gives an empty number.
- Docs, `schema`.

**Done when:** `set: { fee: ... if(weekday(back_on) >= 6, 5, 0) }` holds in a transition, and a test holds it.

**Out of scope:** opening hours and holidays (they are records of the app); weeks that begin on Sunday.
