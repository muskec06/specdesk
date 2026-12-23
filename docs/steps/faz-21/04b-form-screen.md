# Phase 21 / 04b — Public forms: screen

**Goal:** A customer sends the form in a browser.

**Tasks**

- The page `/f/<name>` (`?tenant=<id>`) without signing in, from `GET /api/v1/_forms/<name>`: brand,
  texts in the visitor's language, the fields with the form's own controls, files with a way to take
  one out, errors at their field, the thank-you text. The trap field is hidden from people,
  screen readers and autofill. Loaded apart from the rest: the first load has about 5 KB left in its budget.
- Phone, dark mode, keyboard; a link to the form that a signed-in user can copy.
- `render --text <app> /f/<name>`, so an agent sees the form.
- A real browser test on the helpdesk with a file (scripts/ui-smoke.mjs or its own), and pictures.

**Done when:** the helpdesk takes a ticket from a browser that is not signed in.

**Out of scope:** the studio ([04d](04d-form-studio.md)); captchas; editing after sending; embedding in other sites (the page policy forbids frames).
