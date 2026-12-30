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
