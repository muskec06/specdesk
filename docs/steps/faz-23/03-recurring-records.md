# Phase 23 / 03 — Records that come back

**Goal:** A rent, a service visit or an order that comes back every month is made without a person remembering it.

**Tasks**

- Spec: which objects may repeat; on a record, a person sets the rhythm (day, week, month, year), the end and what is not copied. The copy follows the rules of D-223.
- The job runs once per tenant in the app's time zone, makes no second copy after a restart, and catches up after the server was down.
- The new record is made with the rights of the person who set it up; when they lost them or a check refuses it, they get a notice.
- Form, a list of what repeats, text form, studio field, docs, an example.

**Done when:** a test moves the clock over three months, a restart and a refused copy.

**Out of scope:** rhythms such as `the second Tuesday`.
