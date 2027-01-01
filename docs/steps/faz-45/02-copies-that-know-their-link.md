# Phase 45 / 02 — Copies that know their link

**Goal:** a copied value is right after the link changed, and stays when the source does.

**Tasks**

- A `fetch` may say that it is taken again when its link changes, but not when the linked record does; what somebody typed stays, or not, as the spec says.
- `default: "= translator.rate"` in place of it: the error says what to write.
- DV028 stands at the field of the record the person changed, with a hint that fits it.

**Done when:** giving a line to another translator takes the new price without a hook, and a new price leaves paid jobs alone.

**Out of scope:** copies over more links than now.
