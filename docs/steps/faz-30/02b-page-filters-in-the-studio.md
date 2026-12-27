# Phase 30 / 02b — Page filters in the studio

**Goal:** Page filters are made without the file.

**Tasks**

- The page editor adds, orders and removes filters and picks the field for each object from what it has.
- The preview follows them.

**Done when:** the filters of 02a can be made from nothing in the studio.

**Out of scope:** new kinds of filters.

## Found in 02a, to look at here

`scripts/ui-studio.mjs` failed once on a busy machine: "Your name", typed in "name Name on the form" of the public form
editor, was missing from the running form after "Saved.". It passed 5 of 5 afterwards, and 26 saves with slowed answers
and a slowed processor lost nothing. Not proven, from reading `studio-draft.tsx`: text that is typed but not given yet is
lost when the editor is drawn anew (`version`) or its `fieldset` is disabled (`pendingCheck`) before the box is left.
Prove it with a component test that holds back the answer of the dry run, then keep the typed text.
