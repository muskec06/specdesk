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

### 02b-lines-in-one-go — done (99b3c53)
- What exists: packages/core/src/data/parts.ts (`createPartSaves`: `insert`/`update` with rows, all or none, errors at `line[2].text`); `_parts` in POST and PATCH (route-parts.ts `splitParts`, at most 500 rows) and in OpenAPI; ui model/part-rows.ts (`withParts`: a `related` with `belongs` is a table field `_<object>`; `loadParts`, `partChanges`, `partIssues`), model/paste.ts, keys and paste in app/table-editor.tsx
- For next step: 02c asks what a picker of a row may filter by; the cells are the widgets of every table
- Run: npx vitest run packages/ui/src/app/part-rows.test.tsx packages/core/src/data/parts.test.ts
- Decision: D-411 (no key in the spec: the link already says it)
- Measured in the pilot app: request with five lines 1 save, before 6; a missing quantity stands at its cell
- Open: above 100 lines, with an own currency or without the right to change the record they stay a list; a copy of a record leaves its lines behind

### 02c-narrowed-picks — done (82b5e5a)
- What exists: `filter: "project={project}"` with `project` fetched: core record-links.ts (`withCopies`, `narrowedByCopy` in `checkLinks`), ui model/fetched.ts (`refValue`, `linkedValue`) and app/narrowed-picker.tsx; `VW025` (`unseenParts` in packages/spec/src/load.ts) warns of parts no form shows; sample data picks again when nothing fits
- For next step: 03a needs the user; the comparison app outside the repo runs with both
- Run: npx vitest run packages/core/src/data/narrowed.test.ts packages/ui/src/app/narrowed-picker.test.tsx
- Decision: D-412
- Open: another project at the request does not ask its lines again; a `checks` rule does

### 02d-decided-from-the-list — done (1ee4ab3, d9ce82f)
- What is there: `myApprovals` (core `data/work.ts`) gives `version` and `others`; UI `model/work.ts` (`facts`, `buttons`), `app/work.tsx` runs them; a row to type in for empty tables (`app/table-editor.tsx`); parts of a closed record whole and in order (`model/form-view.ts`).
- For the next step: numbers are written by `model/format.ts` (`percentText` is there) and typed through `app/widgets.tsx`, `model/paste.ts`, the import of core.
- Run: `npx vitest run packages/ui/src/app/work.test.tsx`
- Decision: D-413 (only steps with `approvals` wait in My work).
- Open: several approvals at once; rates read as 0.05 until 02e.

### 02e-rates-in-percent — done (786db0e)
- What is there: `format: percent` on decimals; spec `percent.ts` (`isPercent`, `toPercent`, `fromPercent`, `withoutSign`, `percentPlaces`, warning `SD064`); shown by `formatValue`, typed through `NumberInput` (ui `app/widgets.tsx`), read by `readCell` and the import; Excel columns of type `rate`, `percents` of a sheet row (core `xlsx/`).
- For the next step: none.
- Run: `npx vitest run percent`
- Decision: D-414 (the fraction is stored, files never guess).
- Open: the limits of a report's marks are typed as fractions in the studio; a sheet with a percent column still proposes a plain decimal.

### 02f-no-parameter-in-vain — done (8859fce, 2dc91df)
- What is there: server `query-params.ts` (`queryGuard`, `queryParams` from `toOpenApi`), run for every route under `/api/v1` after the sign-in and before the body; code `AP010`; booleans come to the routes as `true` or `false`.
- For the next step: a new query parameter works only once its OpenAPI entry is there; routes of the studio are listed in `STUDIO`.
- Run: `npx vitest run packages/server/src/query-params.test.ts`
- Decision: D-415 (also in 0.3.x).
- Open: a wrong number (`limit=abc`) of the bell, a timeline or the proposals still counts as none.

### 01a-what-a-view-may-do — done (bbae56e, c6f6863)
- What is there: UI `app/view-records.tsx` (`useRecords`, `useRecord`, `useActions`, `Steps`, `Problems`), `app/view-host.tsx` (the questions, `writes`, filters of the page), `testing/draw-view.tsx` (`drawView`, exported as `@specdesk/ui/testing`); spec `writes` and `checkReached` (CM005); `examples/workshop/components/repairs.ts(x)` with its own test.
- For the next step: a page that is code needs the same host around its view: `ViewHostProvider` with `name`, `props`, `narrowed`.
- Run: `npx vitest run packages/ui/src/app/view-records.test.tsx examples/workshop`
- Decision: D-417; the rows of phase 47 are in the archive and the summary.
- Open: a view does not know who looks at it beyond `$user` in a query; `scaffold component` has no start for one that writes.

### 01b-a-page-that-is-code — done (ea83107, bb72a5e)
- What is there: spec `type: component` + `component` + `window` on a page (`PageDef.full`, VW026); UI `app/window-page.tsx` (`fullPage`, `PageText`), `ComponentPage`, `app/look.ts` (`useLook`); CLI `component-build.ts` (`parts/` per page, `followComponents`), `scaffold component --page`; `examples/workshop` page `heat` with uPlot; `scripts/code-page-check.sh` in CI (image).
- For the next step: a view fills its box with `h-full`; `useRecords`, `useActions`, `<Steps>`, `useSignal`, `useLook` are all a page of code needs so far.
- Run: `npx vitest run packages/ui/src/app/component-page.test.tsx packages/cli/src/component-build.test.ts`
- Decision: D-418 (the CSP stays one for all apps; a saved component goes live in every `serve`).
- Open: over plain http an open page does not learn of new code (no service worker); new components and changed `props` wait for a start; no history of a signal until 04a.

### 01c-a-hall-at-a-glance — done (fe5bcca, 6e5aba1, 48e8582)

- What there is: page `hall` of `examples/workshop` (`components/hall_plan.ts(x)`, `place_x`/`place_y` of a machine in metres): the halls from above, `fit()` lays them out for desk, wall and phone, a panel with open faults, their steps and a new fault; its test, render golden and steps in `scripts/ui-workshop.mjs`.
- Mended on the way: `allowTsNames` (`packages/core/src/hooks/ts-names.ts`): app code may name a `.ts` file `./x.js`; `drawView({ signals })`; `data()` reads other objects in `also`, `ctx.of(object)`; docs of `data.signals` and of sample records.
- Next step uses: `also` and `ctx.of` in text forms; `drawView({ signals })` in tests of views.
- Run: `npx vitest run examples/workshop && node scripts/ui-workshop.mjs`
- Decision: D-419. Eval: a marina page by an agent from the docs alone, 23 calls, in `packages/evals/results/README.md`.
- Open: the limit of 200 open faults and 100 machines on the plan; an empty text in `sample` is refused without naming it; before Node 22.15 a shared file has to be named `.ts`.
