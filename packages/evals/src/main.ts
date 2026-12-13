// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `pnpm evals [task...]`: runs tasks with the replay adapter and writes
 * packages/evals/out/<time>.json plus a short table on stdout.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { formatResults, runTask, type TaskResult } from './harness.js';
import { replayAdapter } from './replay.js';
import { loadTasks } from './task.js';

const PKG = resolve(import.meta.dirname, '..');
const wanted = new Set(process.argv.slice(2));
const results: TaskResult[] = [];
for (const { task, replay } of await loadTasks(join(PKG, 'tasks'))) {
  if (wanted.size && !wanted.has(task.task)) continue;
  if (!replay) {
    console.error(`${task.task}: no replay solution, skipped`);
    continue;
  }
  results.push(await runTask(task, replayAdapter(replay), { repoRoot: resolve(PKG, '../..') }));
}
mkdirSync(join(PKG, 'out'), { recursive: true });
const file = join(PKG, 'out', `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, `${JSON.stringify(results, null, 2)}\n`);
console.log(`${formatResults(results)}\nresults: ${file}`);
process.exitCode = results.every((r) => r.passed) ? 0 : 1;
