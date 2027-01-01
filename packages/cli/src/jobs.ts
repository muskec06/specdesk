// SPDX-License-Identifier: AGPL-3.0-or-later
import { lateLines } from './late.js';
import { parseArgs } from 'node:util';
import {
  createJobRunner,
  createNotifier,
  createPgDb,
  createPgliteDb,
  emailChannel,
  ensurePlatformSchema,
  inAppChannel,
  isUuid,
  loadHooks,
  loadJobs,
  lookAtWatches,
  sendReminders,
  watchName,
  REMINDERS_CRON,
  sql,
  WATCHES_CRON,
  type Db,
  type Notifier,
} from '@specdesk/core';
import {
  formatDiagnostic,
  loadSpecDir,
  nextRun,
  parseCron,
  zonedIso,
  type SpecModel,
} from '@specdesk/spec';
import type { CliResult } from './index.js';
import { noticeWords } from './notice-words.js';
import { parseAt, platformFits, saidAt, trial } from './trial.js';
import { watchWords } from './watch-words.js';

export const JOBS_USAGE = [
  'usage: specdesk jobs <list|run> <dir> [<name>] [--pglite <path>] [--at <time>] [--dry-run|--apply]',
  '  list: jobs of the app, its reminders, dated emails and watches, with their next run (UTC) and, with a database, the last run',
  '  run <name>: run a job now for every tenant (database: --pglite <path> or DATABASE_URL)',
  '  run reminders | run watches: who would hear what, in their language; --apply tells them',
  '  --at <2026-10-05T07:00>: as if it were then; tried and taken back, as with --dry-run (kept with --apply, --pglite only)',
  '  --since <2026-12-01>: reminders, also those since that day that came too late to go by themselves',
  '  --only <object>[.<rule>], --tenant <id>: reminders of one object or rule, of one organisation',
].join('\n');

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `jobs: ${message}\n${JOBS_USAGE}`,
});

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** What the platform looks at by itself for this app, one line each. */
function platformJobs(model: SpecModel): { name: string; cron: string; lines: string[] }[] {
  const when = (r: { date?: string; before?: number; after?: number; where?: string }) =>
    `${r.after ? `${plural(r.after, 'day')} after` : r.before ? `${plural(r.before, 'day')} before` : 'on'} ${r.date}` +
    (r.where ? ` where ${r.where}` : '');
  const dated = model.objects.flatMap((o) => [
    ...(o.reminders ?? []).map(
      (r) =>
        `  ${o.name}.${r.name}  ${when(r)}  to ${[...new Set(r.notify.map((n) => n.to))].join(', ')}`,
    ),
    ...(o.emails ?? [])
      .filter((e) => e.date !== undefined)
      .map((e) => `  ${o.name}.${e.name}  ${when(e)}  email to ${e.to.join(', ')}`),
  ]);
  const watched = (model.views ?? []).flatMap((v) =>
    v.type === 'report'
      ? v.measures.flatMap((m) =>
          m.watch ? [`  ${v.object}/${v.name} ${watchName(m)}  to ${m.watch.to.join(', ')}`] : [],
        )
      : [],
  );
  return [
    { name: 'reminders', cron: REMINDERS_CRON, lines: dated },
    { name: 'watches', cron: WATCHES_CRON, lines: watched },
  ].filter((j) => j.lines.length);
}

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
      options: {
        pglite: { type: 'string' },
        at: { type: 'string' },
        since: { type: 'string' },
        only: { type: 'string' },
        tenant: { type: 'string' },
        'dry-run': { type: 'boolean' },
        apply: { type: 'boolean' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const [sub, dir, name, ...extra] = parsed.positionals;
  if (sub !== 'list' && sub !== 'run') return usage(`unknown jobs command '${sub ?? ''}'`);
  if (dir === undefined || extra.length || (sub === 'list' && name !== undefined))
    return usage(`jobs ${sub} needs one app directory${sub === 'run' ? ' and a job name' : ''}`);
  if (sub === 'run' && name === undefined) return usage('jobs run needs a job name');
  const { apply, at: atText, 'dry-run': dryRun } = parsed.values;
  if (sub === 'list' && (apply || dryRun || atText !== undefined))
    return usage('--at, --dry-run and --apply go with jobs run');
  const { since, only, tenant } = parsed.values;
  if ((since ?? only ?? tenant) !== undefined && (sub === 'list' || name !== 'reminders'))
    return usage('--since, --only and --tenant go with jobs run <dir> reminders');
  if (apply && dryRun) return usage('--dry-run or --apply, not both');
  // A server's own clock goes on: what runs there as of another day stays a trial (D-378).
  if (apply && atText !== undefined && parsed.values.pglite === undefined)
    return usage('--at with --apply is for a database of its own: --pglite <path>');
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
  const at = atText === undefined ? now() : parseAt(atText, zone);
  if (!at) return usage(`--at takes a time like 2026-10-05T07:00, not '${atText!}'`);
  if (since !== undefined) {
    const day = parseAt(since, zone);
    if (!day || since.length !== 10 || since > zonedIso(at, zone).slice(0, 10))
      return usage(`--since takes a day that passed, like 2026-12-01, not '${since}'`);
  }
  const [onlyObject, onlyRule] = only?.split('.') ?? [];
  const wanted = (object: string, rule: string) =>
    object === onlyObject && (onlyRule === undefined || rule === onlyRule);
  const dated = model.objects.flatMap((o) =>
    [...(o.reminders ?? []), ...(o.emails ?? []).filter((e) => e.date !== undefined)].map(
      (r) => [o.name, r.name] as const,
    ),
  );
  if (only !== undefined && !dated.some(([o, r]) => wanted(o, r)))
    return usage(
      `no reminder or dated email '${only}'; there are: ${dated.map((d) => d.join('.')).join(', ') || '(none)'}`,
    );
  if (tenant !== undefined && !isUuid(tenant))
    return usage('--tenant takes the id of an organisation');
  const platform = platformJobs(model);
  const db: Db | undefined = !hasDb
    ? undefined
    : parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  try {
    const tries =
      sub === 'run' &&
      !apply &&
      (dryRun || atText !== undefined || !jobs.some((j) => j.name === name));
    const old = tries ? await platformFits(db!) : undefined;
    if (old) return { code: 1, stdout: old, stderr: '' };
    if (db && !tries) await ensurePlatformSchema(db);
    if (sub === 'list') {
      if (!jobs.length && !platform.length)
        return { code: 0, stdout: `${model.app.name}: no jobs`, stderr: '' };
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
      for (const p of platform)
        lines.push(
          `${p.name}  ${p.cron}  next ${zonedIso(nextRun(parseCron(p.cron), now(), zone), zone)}`,
          ...p.lines,
        );
      return { code: 0, stdout: lines.join('\n'), stderr: '' };
    }
    const own = jobs.some((j) => j.name === name);
    if (!own && !platform.some((p) => p.name === name))
      return usage(
        `no job '${name}'; jobs: ${[...jobs, ...platform].map((j) => j.name).join(', ') || '(none)'}`,
      );
    const publicUrl = env['PUBLIC_URL'];
    if (!own) {
      const look = (on: Db, notifier?: Notifier) =>
        name === 'reminders'
          ? sendReminders(on, model, at, notifier, {
              ...(since === undefined ? {} : { since }),
              ...(tenant === undefined ? {} : { tenantId: tenant }),
              ...(only === undefined ? {} : { only: wanted }),
            })
          : lookAtWatches(on, model, at, {
              ...(notifier ? { notifier } : {}),
              say: watchWords(() => model),
            });
      /** What stays unsaid: older than the platform goes back by itself. */
      const late = async () =>
        name === 'reminders' && (since ?? only ?? tenant) === undefined
          ? lateLines(db!, model, dir, at)
          : [];
      if (apply) {
        // As the server does it: by email too where emails go out.
        const channels = [
          inAppChannel,
          ...(env['SMTP_URL'] ? [emailChannel(noticeWords(model))] : []),
        ];
        const n = await look(db!, createNotifier(channels));
        return {
          code: 0,
          stdout: [`${name}: ${n} told about`, ...(await late())].join('\n'),
          stderr: '',
        };
      }
      const { lines } = await trial(db!, model, dir, look, publicUrl);
      return {
        code: 0,
        stdout: [`${name} as of ${saidAt(at, zone)}`, ...lines, ...(await late())].join('\n'),
        stderr: '',
      };
    }
    const loaded = { jobs: await loadJobs(dir, model), hooks: await loadHooks(dir, model) };
    const start = (on: Db, notifier?: Notifier) =>
      createJobRunner({
        db: on,
        model,
        ...loaded,
        ...(notifier ? { notifier } : {}),
        clock: () => at,
      }).run(name!);
    const tried = tries ? await trial(db!, model, dir, start, publicUrl) : undefined;
    const runs = tried?.value ?? (await start(db!));
    const lines = runs.map(
      (r) =>
        `${r.status} ${r.tenantId}${r.attempts > 1 ? ` (${r.attempts} attempts)` : ''}${r.error ? `: ${r.error}` : ''}`,
    );
    lines.push(
      `${name}: ${runs.filter((r) => r.status === 'ok').length}/${runs.length} tenant(s) ok`,
    );
    if (tried) lines.unshift(`${name} as of ${saidAt(at, zone)}`, ...tried.lines);
    return {
      code: runs.some((r) => r.status === 'failed') ? 1 : 0,
      stdout: lines.join('\n'),
      stderr: '',
    };
  } finally {
    await db?.close();
  }
}
