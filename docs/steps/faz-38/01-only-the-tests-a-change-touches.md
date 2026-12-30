# Phase 38 / 01 — Only the tests a change touches

**Goal:** While working on a step, one command runs the tests that the files changed since `origin/main` can affect, and nothing else.

**Known before:** `vitest --changed` alone is not enough. The packages import each other through `dist`, so a change in
`packages/core/src` finds 7 test files, all in core, and none of server, ui or cli (tried on 2026-12-30).
Phase 37 shows what it is for: before three of its six steps reached main, the full run found tests with old expectations in packages
nobody had looked at (a changed hint in spec broke tests of core and cli). Each of these took a second look of 17 minutes.

**Tasks**

- `pnpm test:changed` runs Vitest with `--changed origin/main` and the dot reporter, over a module graph that goes from package to
  package: `@specdesk/*` resolved to `src` in the test configuration, or the tests of the packages that depend on a changed one.
- Tests that read an app from disk do not import it: a changed file under `examples/<app>/` or `packages-apps/<app>/` runs that app's
  tests, and a changed spec schema or code table runs every test (`forceRerunTriggers`).
- CLAUDE.md: `pnpm test:changed` inside a step, `pnpm test` before the push. CI keeps running every test.

**Done when:** a change to one file of `packages/core` runs fewer test files than `pnpm test` but also those of server and cli that use
it, a change to `examples/purchasing/objects/*.yaml` runs the purchasing tests, and both are shown by a test of the selection; the
numbers and times go into the handover note.

**Out of scope:** changing what CI or the nightly run; caching test results between sessions.
