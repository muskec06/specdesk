# Phase 33 — Live values (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-signals-in-the-spec](../steps/faz-33/01-signals-in-the-spec.md) | done | af47f24 |
| [02-publish-and-spread](../steps/faz-33/02-publish-and-spread.md) | done | 1d7c902 |
| [03-follow-the-values](../steps/faz-33/03-follow-the-values.md) | done | b55ab67 |
| [04a-values-on-pages](../steps/faz-33/04a-values-on-pages.md) | done | 8bb2b37 |
| [04b-signals-in-the-studio](../steps/faz-33/04b-signals-in-the-studio.md) | done | e676b6a |
| [05-hook-and-example](../steps/faz-33/05-hook-and-example.md) | done | 1dd8cb8 |
| [06-measure](../steps/faz-33/06-measure.md) | done | acbfaec |
| [07-phase-33-close](../steps/faz-33/07-phase-33-close.md) | done | 6cb02f6 |

## Handoff notes

### faz-33/01 — done (af47f24)

- What exists: `signals` in app.yaml (`signalSchema`), spec `signals.ts` (`checkSignals` SG001–SG005, `signalTime`, `signalMisfit`), `SignalDef` in `model.app.signals` (times in ms, `read` filled in from `of`); `modelFor` leaves out those a role may not read; `specdesk schema signals`, also over MCP
- For the next step: whoever writes is asked against the whole model, as a role that only writes does not see the signal in its own; `signalMisfit(def, value)` says why a value is refused
- Run: `npx vitest run packages/spec/src/signals.test.ts`
- Decision: D-328
- Room: views text 5097 of 5195 (its query line is short now, in full in the general one), studio 96.5 of 100 KB (settings and theme are parts of their own)
- Open: no editor in the studio, as source only (planned in 33/04); `breaks` case `full` allows a refused read now, as PostgreSQL may let no new connection in

### faz-33/02 — done (1d7c902)

- What exists: core `live/signals.ts` (`createSignalHub`: `start`, `publish`, `read`, `close`), channel `specdesk_signals`; `records.readable(ctx, object, ids)`; `Db.listen(channel, on, back)` calls `back` when it listens again; server `signals.ts` (`POST` and `GET /_signals`), `DA023`; page docs/site/signals.md; `breaks` case `signals` with two servers
- For the next step: the hub has no subscribers yet; a value that is taken goes through `put` (own ones at once, those of others when they are heard), that is the place to tell streams; rights are in `mayRead` and `readable`
- Run: `npx vitest run packages/core/src/live packages/server/src/signals.test.ts`; `node scripts/breaks.mjs signals`
- Decision: D-329
- Measured (real PostgreSQL, 8 savers, 2 listeners): 8,609 saves a second without and 8,699 with 1,000 values a second; spread within 2 ms of the batch
- Open: the whole way of 1,000 values a second through the API is measured in 33/06; a server of an app with signals keeps a second connection of its pool for listening

### faz-33/03 — done (b55ab67)

- What exists: server `live.ts` (`liveRoute`, `parseWatch`, `eventWriter`), core `SignalHub.follow(ctx, watch, wake)` → `take`, `refresh`, `stop`; web `model/signals.ts` (`createSignalFeed`, `watchText`), loaded only by apps with signals
- For the next step: `useApp().signals` (unset without signals or while its part loads): `watch([{signal, key?}])` → off, `get(signal, key)` (same object until there is news; `since` by the device's clock), `all(signal)`, `on(tell)`; made for `useSyncExternalStore`
- Run: `npx vitest run packages/server/src/{live,signals}.test.ts packages/ui/src/model/signals.test.ts`
- Decision: D-330
- Measured: 20 clients that read nothing for a minute at 6,000 values a second: memory flat at 311 MB, 5 MB of 102 MB written to each, then the newest values
- Open: no app shows a value yet, so no browser script has it; it comes with 33/04

### faz-33/04a — done (8bb2b37)

- What exists: `kpi` and `chart` with `signal` (spec views.ts `SIGNAL_BLOCKS`, model block `kind: signal`); web `model/signal-values.ts` (`loadSignalBlock`, `readings`, `signalChart`, `sampleSignals`), `app/signal-block.tsx`; `source.signals(watch)`; `feed.follows(signal, key)`; `render --text --server <url>` with `SPECDESK_TOKEN`; scripts/ui-signals.mjs (nightly)
- For the next step: page editor and the editor of `signals` are 04b; the app in scripts/ui-signals.mjs is what must be possible there; `PLANNED` names 04b
- Run: `npx vitest run packages/ui/src/app/signal-block.test.tsx packages/cli/src/render-signals.test.ts`; `node scripts/ui-signals.mjs` (build:app first)
- Decision: step split into 04a and 04b; D-331
- Fixed beside it: the test "lets others work between two records" was too short for a fast machine (1200 labels now)
- Open: each number with `of` asks for its record by a request of its own, as each `kpi` over records does

### faz-33/04b — done (e676b6a)

- What exists: `/studio/app/signals` (`app/signals-editor.tsx`, `model/signal-editor.ts`); in the page editor `kpi` and `chart` take an object or `signal:<name>` in one choice (`sourceSwitchOps`, `blockTakes` in model/page-editor.ts), limits by `MarksEditor` with `bar={false}`; scripts/ui-studio-signals.mjs (nightly)
- For the next step: nothing of the studio is needed for the hook; `PLANNED` in studio-coverage.test.ts is empty
- Run: `npx vitest run packages/ui/src/app/signals-editor.test.tsx`; `node scripts/ui-studio-signals.mjs` (build:app first)
- Decision: a new figure of a signal with `of` starts without a filter and says so; a signal that a page shows is not removed; choices and yes/no need no `sample` for the preview
- Fixed beside it: blocks of a page and groups of the menu were no list for a screen reader
- Open: a signal is renamed in YAML only; the studio bundle has 2 KB left (97.8 of 100)

### faz-33/05 — done (1dd8cb8)

- What exists: web `app/follow-signals.ts` (`useKept` for blocks and components, `useSignal(name, key?)`), `ComponentModule.signals` → `data.signals` (`SignalNow`), `checkAsked` in spec components.ts (SG001 in component files); server `demo-signals.ts` (`moveSignals`); `scaffold component --signal`; examples/workshop with `send.mjs`; scripts/ui-workshop.mjs (nightly)
- For the next step: `GET /_live?watch=<signal>` and `POST /_signals` are the way to measure; a demo limits writes, so measure without `--demo`
- Run: `pnpm specdesk serve examples/workshop --demo`; `npx vitest run packages/cli/src/workshop.test.ts packages/ui/src/app/signal-component.test.tsx`
- Decision: D-332
- Checked: 2242 tests, 20 browser scripts
- Open: a component cannot link to a record without loading the page anew; `check` sees only signals that are written out, not those from props

### faz-33/06 — done (acbfaec)

- What exists: `scripts/load-signals.mjs` (+ `load-signals-savers.mjs`, a thread of people who save) → load-out/signals.md; a short run every night; "How much it takes" in docs/site/signals.md
- For the next step: numbers for the phase report: 1,000 values a second to 20 clients 11.5% of a core, p95 223 ms, 419 ms across two servers, saves 6.8% slower, memory 207 → 208 MB in ten minutes; all goals met
- Run: `DATABASE_URL=... SIGNAL_MINUTES=0 node scripts/load-signals.mjs`
- Decision: D-333
- Limit: at 100,000 values told a second in one process about 30% of a core, and one save in twenty waits 50 ms

### faz-33/07 — done (6cb02f6)

- What: security review of live values with its fixes (`STREAMS`, `PART` in server live.ts, `take(most)` of the follower, `more` in the `signal` event, `keepRate` in app.ts), eval task `live-values` with replay and two runs, report, steps of phase 34
- For the next step: 34/01 makes room first (studio 97.8 of 100 KB, DECISIONS.md, browser scripts of the night)
- Run: `npx vitest run packages/server/src/signals.test.ts packages/core/src/live packages/evals`
- Decision: D-334
- Open: large ordinary answers nobody reads fill the memory (34/08); a decimal signal has no number of places to show; the MCP tool `objects` says that a spec has errors without naming them
