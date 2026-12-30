# Phase 38 / 05 — No word of the other language

**Goal:** Who reads an app in one language meets no word of another one, nor a name from the files, in notices, titles and the history.

**Known before** (acceptance run of phase 37, a customer with Turkish and English readers): a `title` of `notify` takes one text only, a
map of languages is refused (SD012); `{status}` and `{total}` in it print the stored value (`sold`, `600.00`); the history names a step or
state that is gone by its name in the file ("ungrow işlemini yaptı"); a user made with `admin create-user` has no language until they
choose one, and gets notices in the first of the app.

**Tasks**

- `title` of `notify`, `reminders` and `emails` takes a text for each language, `{field}` in it prints as on the screen of who reads it:
  label of an option, amount with its currency, title of a linked record. `i18n export` lists these titles.
- Titles are worded where they are read (as D-288 does for the platform's own), so a changed language changes old notices too; what a
  reader may not read stays out, as today.
- Names of steps and states that went: their last label is kept (in the snapshot of the schema, or with the entry; a decision line), and
  the history shows it.
- `admin create-user` and `add-member` take `--lang`; the invitation in the screens too.
- A wrong type at one key does not hide the whole object: the other files do not get "unknown object" for it (nine false errors of ten).

**Done when:** in a test, the same notice reads in Turkish for one and in English for another, with the option's label and the amount in
their form; the history of a record that went through a removed step shows no name from the file; one mistake gives one error.

**Out of scope:** translation by a machine; languages other than those the app names.
