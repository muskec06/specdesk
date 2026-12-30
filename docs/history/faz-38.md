# faz-38: handoff notes

### faz-38/01 — done (1a7bbce)

- What: `pnpm test:changed` (scripts/test-changed.mjs) builds and runs the tests that files changed since `origin/main` can touch; `--since HEAD` takes only what is not committed, `--list` runs nothing.
- `readGraph`, `selectTests` (scripts/changed-tests.mjs) follow each imported name through the index files to its module, and count paths written in a test as files it reads (apps, fixtures, documents); schema.ts, codes.ts, package and tool settings ask for every test.
- Numbers, of 338 test files: an app file of training 5 (12 s), ui text/render.ts 88 (5.3 min), core migrate/left.ts 176, purchasing 134; all of them in two shards 9.6 min. A whole step of phase 37 would have touched 227 to 337.
- For the next step: use it inside the step, `pnpm test` before the push.
- Run: `npx vitest run scripts`
- Decision: D-366.
- Open: a type-only import is no edge (the compiler checks those); an index file whose re-export points elsewhere is not followed to its users. Splitting the eval tasks over files made nothing faster.
