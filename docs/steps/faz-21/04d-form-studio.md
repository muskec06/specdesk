# Phase 21 / 04d — Public forms: studio

**Goal:** An app builder makes a public form without YAML.

**Tasks**

- First make room: the UI has about 1 KB left of its 340 KB total. Trim or split the studio chunk
  (66 KB), or decide a new budget with a reason (D-128).
- Studio: list, add, change and remove forms: object, fields and which are needed, set values, texts.
  A field that cannot be asked says why (FM002). A link to the page.
- Making a form offers to add its create-only role: `roles` in app.yaml, `create` on the object, then
  the form; each write passes the check on its own.
- Consider a label per field on the form: "Sender" is right for staff, "Your name" for a visitor.
- `app.forms` leaves PLANNED in studio-coverage.test.ts; scripts/ui-studio.mjs makes a form and opens it.

**Done when:** a form made only in the studio takes a record from a browser that is not signed in.

**Out of scope:** captchas; conditions between fields of a form.
