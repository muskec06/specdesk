# faz-47: handoff notes

### 05-release-0-3 — done (1e9e060)
- What exists: `publish` of release.yml (image to GHCR, then the release, then docs.yml for Pages), `scripts/release-notes.mjs`, issue forms, SECURITY.md, the data of 0.3.0 in `RELEASES` (upgrade-data.test.ts).
- For the next step: `behindSpec` (cli/src/acting-user.ts) names the first thing missing.
- Run: `node scripts/release-notes.mjs 0.3.0 https://github.com/muskec06/specdesk`
- Decision: D-407.
- Open: private vulnerability reports are still off on GitHub (only the owner can turn them on; SECURITY.md speaks of them).

### 02-rules-from-afar — done (1699bf9)
- What exists: `walkRule`, `ruleTooFar`, `LinkedField.via` (spec/src/linked.ts), `ruleTerms` (filter.ts); SQL and single records in core/src/data/linked.ts.
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/rules-from-afar.test.ts`
- Open: the studio edits such a path as text, its pickers offer links only.

### 06-phase-46-close — done (23b1534)
- What exists: `UNOPENED` (core/src/data/export.ts) and `unsaid` (import.ts); `checkRowRule` knows what the role writes (spec/src/load-fields.ts); evals in packages/evals/results/README.md.
- For the next step: three of the mended faults are in 0.3.0, so 47/02 ends well with a 0.3.1.
- Run: `npx vitest run --project node packages/core/src/data/import-differs.test.ts`
- Decision: D-408. No acceptance run: D-407 puts the pilot in its place.
- Open: `docs.yml` after a fix of an older version would put its docs online again.

### 01a-a-role-where-it-holds — done (fa3ed86)
- What exists: `rolesOn` (spec/src/permissions.ts), `rolesHere`, `Actor.linked` and `assumeLinked` (transitions.ts), `onRecord` (core/src/data/record-steps.ts), `elsewhere` of a form (ui/src/model/form-view.ts).
- For the next step: who calls `transitionBlockers` or `amendBlocker` on the server gives `linked`; without it a rule over links is not met.
- Run: `npx vitest run --project node packages/core/src/data/roles-here.test.ts`
- Decision: D-409.
- Open: it is in 0.3.0 too, so 0.3.1 (47/02) should go out soon; `read` and `write` of a field do not look at the record.

### 02-quick-to-mend — done (ec65cd5)
- What exists: "A small release" and "The way back" in docs/RELEASE.md, 0.3.1 in CHANGELOG.md and the packages, workflows on actions for Node 24, `latest` and the docs online only for the highest tag.
- For the next step: nothing; the tag `v0.3.1` is the user's.
- Run: `node scripts/release-notes.mjs 0.3.1 https://github.com/muskec06/specdesk --dated`
- Decision: D-410.
- Open: `publish` with the new actions runs for the first time with that tag; when it fails, mend it on main and run the job again or release 0.3.2.

### 01b-side-by-side — done (8ded81b)
- What exists: the list "What came out" in docs/steps/faz-47/01b-side-by-side.md; `adds` in packages/spec/src/load-fields.ts: the hint of `SD055` no longer suggests sums that give another figure.
- For the next step: 02b starts at the related records of a form; the lines are those with `belongs: true`.
- Run: `npx vitest run packages/spec/src/rollup.test.ts`
- Decision: none; the two gaps met in every document became steps 02b and 02c, the rest wishes.
- Open: the app of the comparison stays outside the repository; its last 3 figures were not tried with a hook.
