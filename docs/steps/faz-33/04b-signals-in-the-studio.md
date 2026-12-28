# Phase 33 / 04b — Signals in the studio

**Goal:** Signals and the blocks that show them are made and changed by choice, without YAML.

**Tasks**

- Page editor: `kpi` and `chart` take records or a signal; with a signal its key or filter, `limit` and `marks` by choice.
- An editor of `signals` in app.yaml, in a part of its own: name, type, unit, options, `of`, who reads and writes, `every`, `stale_after`, `sample`, with the checks beside the fields.
- `studio-coverage.test.ts`: take `app.signals` out of `PLANNED`, and count the keys of `SIGNAL_BLOCKS` (views.ts) in.
- The preview shows samples (is there: `preview.tsx` asks `sampleSignals`); try it with a signal that is only in the draft.

**Done when:** the page of `scripts/ui-signals.mjs` can be made in the studio from an empty app, and its text form is the same.

**Out of scope:** sending values from the studio.
