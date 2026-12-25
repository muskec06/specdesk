# Phase 25 / 05a — Sending a record to somebody outside

**Goal:** An order or offer goes to the supplier or customer by email from its page.

**Tasks**

- `send: { to, subject, text }` on a print view: addresses from a field of the record or of a link, subject and text as templates; the PDF is attached; the person sees and can change all of it before it goes.
- It stands in the activity with who sent it, to whom and what file, and whether it left; a limit per person and day.
- A transition can open the window (`send: <print view>` on it).

**Done when:** an order goes to its supplier with its PDF in a test with a mail server; the limit and rights are tested.

**Out of scope:** reading answers; mass mail; agents and the studio (05b).
