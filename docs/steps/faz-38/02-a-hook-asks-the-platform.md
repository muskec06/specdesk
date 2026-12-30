# Phase 38 / 02 — A hook asks the platform, not the machine

**Goal:** A hook gets time, records and messages from `ctx` only, so the same input gives the same result in a test, in a replay and on
every server.

**Known before:** `check` does not parse hooks, it scans their lines for exports (D-070), and `packages/spec` has no TypeScript parser.
The scan has to leave out comments and texts.

**Tasks**

- `specdesk check` reports, with a new code of the HK family, each use of `Date.now()`, `new Date()` without arguments, `Math.random()`,
  `fetch`, `process.env` and imports of `node:fs`, `node:child_process`, `node:net`, `node:http` and `node:https` in `hooks/`.
- A job (`hooks/_jobs.ts`) runs outside a write and may have to ask another program: there only the clock and chance are refused.
- The message names what to use instead in one line (`ctx.now`, `ctx.today`, `ctx.records`, a webhook in app.yaml);
  `specdesk explain <code>` gives an example.
- A line can be allowed with a comment that states the reason; `check --json` lists the allowed lines.
- The hook reference and `specdesk schema hooks` say the rule in one sentence; the changelog names it under Breaking.

**Done when:** a hook with `Date.now()` fails `specdesk check` with `file:line code message` in a test, the same hook with `ctx.now`
passes, one that has it in a comment or a text passes too, and every app under `examples/` and `packages-apps/` still checks clean.

**Out of scope:** components (browser code); a sandbox that enforces the rule at run time; giving hooks an HTTP client.
