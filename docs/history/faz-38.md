# faz-38: handoff notes

### faz-38/01 — done (1a7bbce)

- What: `pnpm test:changed` (scripts/test-changed.mjs) builds and runs the tests that files changed since `origin/main` can touch; `--since HEAD` takes only what is not committed, `--list` runs nothing.
- `readGraph`, `selectTests` (scripts/changed-tests.mjs) follow each imported name through the index files to its module, and count paths written in a test as files it reads (apps, fixtures, documents); schema.ts, codes.ts, package and tool settings ask for every test.
- Numbers, of 338 test files: an app file of training 5 (12 s), ui text/render.ts 88 (5.3 min), core migrate/left.ts 176, purchasing 134; all of them in two shards 9.6 min. A whole step of phase 37 would have touched 227 to 337.
- For the next step: use it inside the step, `pnpm test` before the push.
- Run: `npx vitest run scripts`
- Decision: D-366.
- Open: a type-only import is no edge (the compiler checks those); an index file whose re-export points elsewhere is not followed to its users. Splitting the eval tasks over files made nothing faster.

### faz-38/02 — done (d156f2b)

- What: `checkHookCode` (packages/spec/src/hook-check.ts) finds what a hook asks the machine (clock, chance, network, files, settings) and gives HK003; it blanks comments, texts and patterns first, code inside `${}` counts.
- `// allow HK003: <reason>` on the line or alone before it lets it pass; `check --json` lists these under `allowed`. `hooks/_jobs.ts` is refused only clock and chance; `_shared.ts` counts as a hook.
- For the next step: `ctx.now`, `ctx.today` are as before; the hook reference and `schema hooks` have the rule in one sentence.
- Run: `npx vitest run packages/spec/src/hook-check.test.ts packages/cli/src/index.test.ts`
- Decision: D-367.
- Open: files that hooks import from outside `hooks/` are not looked at, nor a clock reached by another name (`const D = Date`); it finds mistakes, not malice.

### faz-38/03 — done (5a3f23e)

- What: `hookTypes(model)`, `sameTypes` (packages/spec/src/hook-types.ts); `specdesk types <dir>` writes `hooks/_types.d.ts` (packages/cli/src/types.ts: `refreshTypes`, `checkWritten`); HK004 is a warning when it is behind the spec.
- `HookContext<Objects, 'loan'>`, `HookDoc<Objects, 'loan'>` (before_save: each field may be missing), `Objects['loan']` for the other hooks and `prev`, `JobContext<Objects>`. Without parameters all is as before.
- scaffold, `add`, the MCP write tools and the studio write the file again where an app has it; computed, counted and live fields are `readonly`; rows of `list` have no tables.
- Run: `npx vitest run packages/cli/src/types.test.ts packages/spec/src/hook-types.test.ts`
- Decision: D-368.
- Open: only `tsc` or an editor checks a hook against the types, `specdesk check` does not; `where` values are not typed by field; linked paths in filters are not known.
