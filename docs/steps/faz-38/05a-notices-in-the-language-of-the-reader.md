# Phase 38 / 05a — Notices in the language of the reader

**Goal:** Who reads an app in one language meets no word of another one, nor a stored value, in the titles of notices.

**Known before** (acceptance run of phase 37, a customer with Turkish and English readers): a `title` of `notify` takes one text only, a
map of languages is refused (SD012); `{status}` and `{total}` in it print the stored value (`sold`, `600.00`).

**Tasks**

- `title` of `notify` and `reminders`, and what a hook says with `ctx.notify`, takes a text for each language; `{field}` in it prints as on
  the screen of who reads it: label of an option, amount with its currency, title of a linked record. `i18n export` lists these titles.
- Titles are worded where they are read (as D-288 does for the platform's own), so a changed language changes old notices too; what a
  reader may not read stays out, as today.

**Done when:** in a test, the same notice reads in Turkish for one and in English for another, with the option's label and the amount in
their form.

**Out of scope:** 05b; translation by a machine; languages other than those the app names.
