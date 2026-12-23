# Phase 21 / 04b — Public forms: screen and studio

**Goal:** A customer sends the form in a browser, and an app builder makes one without YAML.

**Tasks**

- The page `/f/<name>` (`?tenant=<id>`) without signing in, from `GET /api/v1/_forms/<name>`: brand,
  texts in the visitor's language, the fields with the form's own controls, files with a way to take
  one out, errors at their field, the thank-you text. The trap field is hidden from people,
  screen readers and autofill. Loaded apart from the rest: the first load has about 5 KB left in its budget.
- Phone, dark mode, keyboard; a link to the form that a signed-in user can copy.
- `render --text <app> /f/<name>`, so an agent sees the form.
- Studio: list, add, change and remove forms; making one offers to add its create-only role;
  `app.forms` leaves PLANNED in studio-coverage.test.ts. FM002 reasons shown when a field cannot be asked.
- A real browser test on the helpdesk with a file (scripts/ui-smoke.mjs or its own), and pictures.

**Done when:** the helpdesk takes a ticket from a browser that is not signed in.

**Out of scope:** captchas; editing after sending; embedding in other sites (the page policy forbids frames).
