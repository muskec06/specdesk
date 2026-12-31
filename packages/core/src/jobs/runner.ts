// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Scheduled jobs (D-078): each job has a row in sd_core.jobs with its next run; a process
 * runs a due job only after taking its lease, so several servers never run it twice. A run
 * calls the hook once per tenant, each in its own transaction, retried once on failure, and
 * logs one sd_core.job_runs row per tenant.
 */
import { dayTools } from '../hooks/days.js';
import { localDate, nextRun, parseCron, type JobDef, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Trace } from '../db/trace.js';
import { createRecordService, type Ctx } from '../data/records.js';
import { uuidv7 } from '../data/uuid.js';
import { createHookCalls } from '../hooks/calls.js';
import { hookRecords } from '../hooks/records.js';
import type { DayTools, HookRecords, Hooks, Untyped } from '../hooks/types.js';
import { saidTitle } from '../notify/title.js';
import { createNotifier, membersWithRole, type Notifier } from '../notify/notify.js';

/** `JobContext<Objects>` knows the fields, as `HookContext` does. */
export interface JobContext<M = Untyped> extends DayTools {
  tenantId: string;
  /** When this run started. */
  now: Date;
  /** The date then in the app's time zone (YYYY-MM-DD). */
  today: string;
  job: string;
  /** Full access, in the run's transaction. */
  records: HookRecords<M>;
  /** Notifies a user or every member with a role (D-076). */
  notify(
    to: { user: string } | { role: string },
    title: string | Record<string, string>,
    record?: { object: keyof M & string; id: string },
  ): Promise<void>;
}

export type JobFn = (ctx: JobContext) => void | Promise<void>;
export type Jobs = Map<string, JobFn>;

export interface JobRun {
  job: string;
  tenantId: string;
  status: 'ok' | 'failed';
  attempts: number;
  error?: string;
}

export interface JobRunner {
  /** Runs every job that is due at `clock()` and whose lease this process gets. */
  tick(): Promise<JobRun[]>;
  /** Runs one job now for every tenant (manual run; schedule unchanged). */
  run(name: string): Promise<JobRun[]>;
  /** Calls tick every `intervalMs` until stop(). */
  start(intervalMs?: number): void;
  /** Stops ticking; resolves once a tick that is running has finished (graceful shutdown). */
  stop(): Promise<void>;
}

/**
 * A platform job (faz-13/02): runs once per schedule, not per tenant, e.g. the scheduled
 * backup. It shares the lease of app jobs, so one process runs it.
 */
export interface SystemJob {
  /** Row name in sd_core.jobs; prefixed `sd:` so it never meets an app job. */
  name: string;
  cron: string;
  /** `cron` is in UTC, not on the app's clock. */
  utc?: boolean;
  run(now: Date): Promise<void>;
}

export interface JobRunnerOptions {
  db: Db;
  model: SpecModel;
  jobs: Jobs;
  hooks?: Hooks;
  /** Platform jobs (scheduled backups). */
  system?: SystemJob[];
  notifier?: Notifier;
  /** Time source (tests pass a fake clock). */
  clock?: () => Date;
  /** Wraps each job run (one per tenant) and system job run in a span (faz-14/04b). */
  trace?: Trace;
  /** Lease holder name; unique per process. */
  owner?: string;
  /** How long a lease is held at most. */
  leaseMs?: number;
}

const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0]!;

export function createJobRunner(o: JobRunnerOptions): JobRunner {
  const clock = o.clock ?? (() => new Date());
  const owner = o.owner ?? uuidv7();
  const leaseMs = o.leaseMs ?? 10 * 60_000;
  const app = o.model.app.name;
  const zone = o.model.app.timezone;
  const notifier = o.notifier ?? createNotifier();
  const trace: Trace = o.trace ?? ((_name, _attributes, run) => run());
  const defs = new Map((o.model.app.jobs ?? []).map((j) => [j.name, j]));
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;

  async function once(def: JobDef, tenantId: string, now: Date): Promise<void> {
    const fn = o.jobs.get(def.name);
    if (!fn) throw new Error(`job hook '${def.hook}' is not loaded`);
    await o.db.transaction(async (tx) => {
      const svc = createRecordService(tx, o.model, {
        ...(o.hooks ? { hooks: o.hooks } : {}),
        notifier,
        ...(o.clock ? { clock: () => now } : {}),
      });
      const ctx: Ctx = { tenantId };
      const calls = createHookCalls();
      const records = hookRecords(svc, ctx, calls);
      const jobCtx: JobContext = {
        tenantId,
        now,
        today: localDate(now, zone),
        ...dayTools,
        job: def.name,
        records,
        notify: (to, title, record) =>
          calls.call('ctx.notify', async () => {
            const userIds = 'role' in to ? await membersWithRole(tx, tenantId, to.role) : [to.user];
            await notifier.notify(tx, {
              tenantId,
              userIds,
              app,
              object: record?.object ?? '_job',
              ...saidTitle(title, o.model.app.languages?.[0]),
              ...(record ? { recordId: record.id, link: `/${record.object}/${record.id}` } : {}),
            });
          }),
      };
      try {
        await calls.run(() => fn(jobCtx));
      } finally {
        calls.close();
      }
    });
  }

  async function runFor(def: JobDef, now: Date): Promise<JobRun[]> {
    const tenants = await o.db.query<{ id: string }>(
      sql`SELECT id FROM sd_core.tenants ORDER BY created_at, id`,
    );
    const out: JobRun[] = [];
    for (const { id: tenantId } of tenants) {
      const run = await trace(
        `job ${def.name}`,
        { 'specdesk.job': def.name, 'specdesk.tenant_id': tenantId },
        async () => {
          const started = Date.now();
          let error: string | undefined;
          let attempts = 0;
          for (; attempts < 2;) {
            attempts++;
            try {
              await once(def, tenantId, now);
              error = undefined;
              break;
            } catch (e) {
              error = firstLine(e);
            }
          }
          const run: JobRun = {
            job: def.name,
            tenantId,
            status: error === undefined ? 'ok' : 'failed',
            attempts,
          };
          if (error !== undefined) run.error = error;
          await o.db.query(sql`INSERT INTO sd_core.job_runs
            (id, app, name, tenant_id, started_at, duration_ms, status, attempts, error)
            VALUES (${uuidv7()}, ${app}, ${def.name}, ${tenantId}, ${now.toISOString()},
              ${Date.now() - started}, ${run.status}, ${attempts}, ${error ?? null})`);
          return run;
        },
        (r) => r.error,
      );
      out.push(run);
    }
    return out;
  }

  /** A system job: one attempt plus one retry, logged without a tenant. */
  function runSystem(job: SystemJob, now: Date): Promise<JobRun[]> {
    return trace(
      `job ${job.name}`,
      { 'specdesk.job': job.name },
      () => runSystemOnce(job, now),
      (r) => r[0]?.error,
    );
  }

  async function runSystemOnce(job: SystemJob, now: Date): Promise<JobRun[]> {
    const started = Date.now();
    let error: string | undefined;
    let attempts = 0;
    for (; attempts < 2;) {
      attempts++;
      try {
        await job.run(now);
        error = undefined;
        break;
      } catch (e) {
        error = firstLine(e);
      }
    }
    const run: JobRun = {
      job: job.name,
      tenantId: '',
      status: error === undefined ? 'ok' : 'failed',
      attempts,
      ...(error !== undefined ? { error } : {}),
    };
    await o.db.query(sql`INSERT INTO sd_core.job_runs
      (id, app, name, tenant_id, started_at, duration_ms, status, attempts, error)
      VALUES (${uuidv7()}, ${app}, ${job.name}, ${null}, ${now.toISOString()},
        ${Date.now() - started}, ${run.status}, ${attempts}, ${error ?? null})`);
    return [run];
  }

  const scheduled: {
    name: string;
    cron: string;
    zone?: string | undefined;
    exec: (now: Date) => Promise<JobRun[]>;
  }[] = [
    ...[...defs.values()].map((def) => ({
      name: def.name,
      cron: def.cron,
      zone,
      exec: (now: Date) => runFor(def, now),
    })),
    ...(o.system ?? []).map((job) => ({
      name: job.name,
      cron: job.cron,
      zone: job.utc ? undefined : zone,
      exec: (now: Date) => runSystem(job, now),
    })),
  ];

  async function tick(): Promise<JobRun[]> {
    const now = clock();
    const out: JobRun[] = [];
    for (const def of scheduled) {
      const cron = parseCron(def.cron);
      const next = nextRun(cron, now, def.zone).toISOString();
      // Another zone is another schedule.
      const schedule = def.zone ? `${def.cron} ${def.zone}` : def.cron;
      // A new or rescheduled job starts from its next run after now.
      await o.db.query(sql`INSERT INTO sd_core.jobs (app, name, cron, next_run_at)
        VALUES (${app}, ${def.name}, ${schedule}, ${next})
        ON CONFLICT (app, name) DO UPDATE SET cron = excluded.cron,
          next_run_at = CASE WHEN sd_core.jobs.cron = excluded.cron
            THEN sd_core.jobs.next_run_at ELSE excluded.next_run_at END`);
      const until = new Date(now.getTime() + leaseMs).toISOString();
      const got = await o.db.query(sql`UPDATE sd_core.jobs SET lease_owner = ${owner},
          lease_until = ${until}
        WHERE app = ${app} AND name = ${def.name} AND next_run_at <= ${now.toISOString()}
          AND (lease_until IS NULL OR lease_until < ${now.toISOString()})
        RETURNING next_run_at`);
      if (!got.length) continue;
      try {
        out.push(...(await def.exec(now)));
      } finally {
        await o.db.query(sql`UPDATE sd_core.jobs SET next_run_at = ${next},
            last_run_at = ${now.toISOString()}, lease_owner = NULL, lease_until = NULL
          WHERE app = ${app} AND name = ${def.name} AND lease_owner = ${owner}`);
      }
    }
    return out;
  }

  return {
    tick,
    async run(name) {
      const def = defs.get(name);
      if (!def)
        throw new Error(`no job '${name}'; jobs: ${[...defs.keys()].join(', ') || '(none)'}`);
      return runFor(def, clock());
    },
    start(intervalMs = 30_000) {
      if (timer || !scheduled.length) return;
      timer = setInterval(() => {
        if (running) return;
        running = tick()
          .then(() => undefined)
          .catch(() => undefined)
          .finally(() => {
            running = undefined;
          });
      }, intervalMs);
      timer.unref?.();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await running;
    },
  };
}
