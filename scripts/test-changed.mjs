// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `pnpm test:changed`: the tests that the files changed since origin/main can touch (faz-38/01).
 *   --since <ref>   changed since another commit; HEAD: only what is not committed
 *   --list          say which, run nothing
 * CI and `pnpm test` before a push run all of them.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { changedFiles, readGraph, selectTests } from './changed-tests.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { values } = parseArgs({
  options: { since: { type: 'string', default: 'origin/main' }, list: { type: 'boolean' } },
});

let changed;
try {
  changed = changedFiles(root, values.since);
} catch {
  console.error(`no commit '${values.since}' here; git fetch origin main, or --since <ref>`);
  process.exit(2);
}
const graph = readGraph(root);
const { tests, all } = selectTests(graph, changed);
if (values.list) for (const t of tests) console.log(t);
console.log(
  `${changed.length} changed file(s) since ${values.since}: ${tests.length} of ${graph.tests.size} test files` +
    (all ? ` (${all} touches every test)` : ''),
);
if (values.list || !tests.length) process.exit(0);

// The packages see each other through dist.
const bin = (name) => join(root, 'node_modules/.bin', name);
const run = (name, args) => spawnSync(bin(name), args, { cwd: root, stdio: 'inherit' }).status ?? 1;
process.exit(
  run('tsc', ['-b', '--pretty', 'false']) ||
    run('vitest', ['run', '--reporter=dot', ...(all ? [] : tests)]),
);
