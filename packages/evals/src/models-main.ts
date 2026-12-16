// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `pnpm evals:models [--model id] [--runs n] [--tag t] [task...]` (faz-11/04): the eval tasks on the
 * models of models.yaml through OpenRouter. Writes results/<date>-<model>.jsonl (one line per
 * run, with tokens and cost) and prints a table per model. The key is OPENROUTER_API_KEY or
 * one an HTTPS proxy adds (NODE_USE_ENV_PROXY=1 makes Node's fetch use HTTPS_PROXY).
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { z } from 'zod';
import { formatResults, runTask, type TaskResult } from './harness.js';
import { modelAdapter } from './model.js';
import { openRouterClient, type Budget } from './openrouter.js';
import { loadTasks } from './task.js';

const PKG = resolve(import.meta.dirname, '..');
const Config = z.strictObject({
  runs: z.number().int().positive(),
  cap_usd: z.number().positive(),
  parallel: z.number().int().positive().default(1),
  models: z.array(z.strictObject({ id: z.string() })).min(1),
});

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { model: { type: 'string' }, runs: { type: 'string' }, tag: { type: 'string' } },
});
const config = Config.parse(parse(readFileSync(join(PKG, 'models.yaml'), 'utf8')));
const runs = values.runs ? Number(values.runs) : config.runs;
const wanted = new Set(positionals);
const tasks = (await loadTasks(join(PKG, 'tasks')))
  .map((t) => t.task)
  .filter((t) => !wanted.size || wanted.has(t.task));
const day = new Date().toISOString().slice(0, 10);

/** Runs jobs with at most n at a time, in order of start. */
async function pool<T>(n: number, jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, jobs.length) }, async () => {
      while (i < jobs.length) {
        const k = i++;
        out[k] = await jobs[k]!();
      }
    }),
  );
  return out;
}

let failed = false;
for (const m of config.models.filter((x) => !values.model || x.id === values.model)) {
  const budget: Budget = { capUsd: config.cap_usd, spent: 0 };
  const file = join(
    PKG,
    'results',
    `${day}-${m.id.split('/').pop()}${values.tag ? `-${values.tag}` : ''}.jsonl`,
  );
  const jobs = Array.from({ length: runs }, (_, r) =>
    tasks.map((task) => async (): Promise<TaskResult & { round: number }> => {
      const adapter = modelAdapter(openRouterClient({ model: m.id, budget }));
      const res = {
        round: r + 1,
        ...(await runTask(task, adapter, { repoRoot: resolve(PKG, '../..') })),
      };
      appendFileSync(file, `${JSON.stringify(res)}\n`);
      console.error(`${res.passed ? 'PASS' : 'FAIL'} ${m.id} r${res.round} ${task.task}`);
      return res;
    }),
  ).flat();
  const results = await pool(config.parallel, jobs);
  console.log(`${formatResults(results)}\ncost $${budget.spent.toFixed(4)} · ${file}`);
  failed ||= !results.every((r) => r.passed);
}
process.exitCode = failed ? 1 : 0;
