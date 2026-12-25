# Phase 28 / 01b — Messages in the studio

**Goal:** Somebody without YAML, and an agent, set up an email to people outside at the first try.

**Tasks**

- Studio: an editor for `emails` (when, to whom, subject, text, PDF) next to the reminders; renaming a
  field keeps them right. Remove `object.emails` from PLANNED in `studio-coverage.test.ts`.
- `specdesk render --text` shows the written email of a record, so that a text can be checked.
- An eval task with a replay (both models missed it in faz-27/05) and the check in
  `packages/evals/builds/training.yaml`.

**Done when:** the task passes with a replay, and the studio makes the email of the training app.

**Out of scope:** new ways to send.
