# Phase 40 / 01b — Not while another is open

**Goal:** "no second instrument while one is overdue" is a rule in the spec.

**Why:** it took a hook in two runs (the tools of phase 38, the music school of phase 39). A count cannot say it: `counts` stores its
number, and "overdue" is another number tomorrow, without a change of any record.

**Tasks**

- A rule under `checks` that looks at other records when a record is saved, for example
  `none: loan, where: "customer={customer}&status=lent&due[lt]=$today"` with the same `message` and `field`; `{field}` stands for a
  value of the record that is saved. The record itself never counts.
- When it is asked: for a new record, when a value it reads changes, and for named transitions (`on: [lend]`).
- Two people at the same moment: the rule and the write must hold together, as a limit on a count does; say in the docs what does not.
- It looks at records the person may not see, as limits do; the refusal says the message and nothing of the record.
- The filter is checked like any other (object, fields, operators, an index hint where the list has one); the browser does not ask it
  while somebody types; `schema`, studio (shown and kept, written in the file), docs.

**Done when:** a loan is refused while another is overdue and two bookings of a room cannot overlap, without hooks, and tests hold it.

**Out of scope:** sums over other records in a rule; rules over two links.
