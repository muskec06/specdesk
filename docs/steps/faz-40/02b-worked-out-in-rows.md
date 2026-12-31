# Phase 40 / 02b — Worked out unless typed, in rows

**Goal:** a line of an order takes the same `default: "= …"` as the record itself.

**Why:** "the discount is ten percent from ten pieces on, unless somebody types another" is a value of a line; 02a refuses it (SD062).

**Tasks**

- `computePlan(def).rows` gets the open steps of 02a, `computeRows` the rows as they were. A client sends whole rows, so a value alone
  does not tell that it was typed: a row with the same id and the same value as before, which was worked out then, follows.
- The table editor of the form shows the value as it is worked out, sends only typed ones, and says which it is in the little room
  a cell has (phone cards too); the text form as well.
- Sample data, `db apply` (stored rows stay), `check`: SD062 for rows goes; the start package has 0.9 KB left.

**Done when:** a line gets its value by itself and keeps a typed one, on the server and in the form, and tests hold it.

**Out of scope:** rows that read fields of the record.
