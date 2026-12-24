// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import {
  createJobRunner,
  createPgDb,
  createPgliteDb,
  ensurePlatformSchema,
  loadHooks,
  loadJobs,
  sql,
  type Db,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir, nextRun, parseCron, zonedIso } from '@specdesk/spec';
import type { CliResult } from './index.js';

export const JOBS_USAGE = [
  'usage: specdesk jobs <list|run> <dir> [<name>] [--pglite <path>]',
  '  list: jobs of the app with their next run (UTC) and, with a database, the last run',
  '  run <name>: run a job now for every tenant (database: --pglite <path> or DATABASE_URL)',
].join('\n');

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `jobs: ${message}\n${JOBS_USAGE}`,
});

/** `specdesk jobs list|run` (D-078). */
export async function jobsCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
  now: () => Date = () => new Date(),
): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { pglite: { type: 'string' } },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const [sub, dir, name, ...extra] = parsed.positionals;
  if (sub !== 'list' && sub !== 'run') return usage(`unknown jobs command '${sub ?? ''}'`);
  if (dir === undefined || extra.length || (sub === 'list' && name !== undefined))
    return usage(`jobs ${sub} needs one app directory${sub === 'run' ? ' and a job name' : ''}`);
  if (sub === 'run' && name === undefined) return usage('jobs run needs a job name');
  const url = env['DATABASE_URL'];
  const hasDb = parsed.values.pglite !== undefined || !!url;
  if (sub === 'run' && !hasDb)
    return usage('no database: pass --pglite <path> or set DATABASE_URL');

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  const jobs = model.app.jobs ?? [];
  const zone = model.app.timezone;
  const db: Db | undefined = !hasDb
    ? undefined
    : parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  try {
    if (db) await ensurePlatformSchema(db);
    if (sub === 'list') {
      if (!jobs.length) return { code: 0, stdout: `${model.app.name}: no jobs`, stderr: '' };
      const lines: string[] = [];
      for (const j of jobs) {
        let line = `${j.name}  ${j.cron}  ${j.hook}  next ${zonedIso(nextRun(parseCron(j.cron), now(), zone), zone)}`;
        if (db) {
          const [last] = await db.query<{ started_at: string; status: string; n: number }>(sql`
            SELECT max(started_at)::text AS started_at,
              CASE WHEN bool_and(status = 'ok') THEN 'ok' ELSE 'failed' END AS status,
              count(*)::int AS n
            FROM sd_core.job_runs WHERE app = ${model.app.name} AND name = ${j.name}
              AND started_at = (SELECT max(started_at) FROM sd_core.job_runs
                WHERE app = ${model.app.name} AND name = ${j.name})`);
          line += last?.n ? `  last ${last.status} (${last.n} tenant(s))` : '  never run';
        }
        lines.push(line);
      }
      return { code: 0, stdout: lines.join('\n'), stderr: '' };
    }
    if (!jobs.some((j) => j.name === name))
      return usage(`no job '${name}'; jobs: ${jobs.map((j) => j.name).join(', ') || '(none)'}`);
    const runner = createJobRunner({
      db: db!,
      model,
      jobs: await loadJobs(dir, model),
      hooks: await loadHooks(dir, model),
      clock: now,
    });
    const runs = await runner.run(name!);
    const lines = runs.map(
      (r) =>
        `${r.status} ${r.tenantId}${r.attempts > 1 ? ` (${r.attempts} attempts)` : ''}${r.error ? `: ${r.error}` : ''}`,
    );
    lines.push(
      `${name}: ${runs.filter((r) => r.status === 'ok').length}/${runs.length} tenant(s) ok`,
    );
    return {
      code: runs.some((r) => r.status === 'failed') ? 1 : 0,
      stdout: lines.join('\n'),
      stderr: '',
    };
  } finally {
    await db?.close();
  }
}
