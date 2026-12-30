# Phase 38 / 05b — No name from the files

**Goal:** The history names no step or state as the files do, a new member has a language from the start, and one mistake is one error.

**Known before** (acceptance run of phase 37): the history names a step or state that is gone by its name in the file ("ungrow işlemini
yaptı"); a user made with `admin create-user` has no language until they choose one, and gets notices in the first of the app; `subject`
and `text` of `emails` take one text for everybody.

**Tasks**

- Names of steps and states that went: their last label is kept (in the snapshot of the schema, or with the entry; a decision line), and
  the history shows it.
- `admin create-user` and `add-member` take `--lang`; the invitation in the screens too.
- `subject` and `text` of `emails` take a text for each language: that of the member with this address, else the first of the app.
  `i18n export` lists them; the page where an admin turns them on shows each language.
- A wrong type at one key does not hide the whole object: the other files do not get "unknown object" for it (nine false errors of ten).

**Done when:** the history of a record that went through a removed step shows no name from the file; one mistake gives one error.

**Out of scope:** translation by a machine; languages other than those the app names.
