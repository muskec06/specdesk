# Phase 33 / 04 — Values on pages

**Goal:** A page shows a value as it is now, and says so when it is old.

**Tasks**

- `kpi` with `signal` (and `key`): value, unit, colours by the limits of `marks`. `chart: bar` and `hbar` with `signal`: a bar for each key, by the record's name with `of`.
- `chart: line` with `signal`: the points since the page was opened, at most 300, and a line that says so.
- A value older than `stale_after` turns pale and says how old it is; one that never came is `—`, not 0. Age by the server's clock.
- At most one drawing a second; numbers do not move their neighbours; screen readers are not told of every change; the page works without a stream by asking again.
- `render --text` shows `sample`, or the newest values of a running server with `--server`. Studio: signal, key and limits by choice, and an editor of `signals` itself in a part of its own (until then as source; `PLANNED` in studio-coverage.test.ts).

**Done when:** a page with 50 values is right in light, dark, on a phone and as text, and a source that falls silent shows within `stale_after`.

**Out of scope:** `status` strips (they count records and are live already); signals in lists and forms; emails of pages.
