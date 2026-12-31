# Phase 41 / 03 — Lines that know their record

**Goal:** the last hook of an order form goes, and what the screen can do with a record a command can do too.

**Tasks**

- A default in a line may name a field of the record (`portions: { type: int, default: "= order.guests" }`; find the spelling that
  cannot be confused with a field of the line). It follows as D-383 says, for a copy too.
- `data copy`: a new record from another one, as the button does; the text form of `/order/new?copy=…` shows it.
- An import says which options there are and which part of a list is none; a number that cannot be read asks for a number.
- `(worked out)` and `(read-only)` of the text form in the language of the reader.

**Done when:** the order of the acceptance run of phase 40 has no hook.

**Out of scope:** formulas over other records.
