// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync } from 'node:fs';
import { packageAssets } from './package-assets.js';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  MigrationError,
  NewerDatabaseError,
  PLATFORM_SCHEMA_VERSION,
  checkPlatformSchema,
  applyMigration,
  createPgDb,
  createPgliteDb,
  formatMigrationIssue,
  createJobRunner,
  scheduledBackup,
  diskStore,
  memoryStore,
  type FileStore,
  loadHooks,
  loadJobs,
  loadRoutes,
  planMigration,
  planText,
  searchIndexText,
  queuedEmails,
  createAskSender,
  drainWebhooks,
  missingEnv,
  remindersJob,
  watchesJob,
  historyJob,
  writeDueEmails,
  repeatsJob,
  assignmentReminders,
  keepingJob,
  takeOutsJob,
  filesJob,
  purgeJob,
  alignReportMails,
  reportMailsJob,
  createNotifier,
  emailChannel,
  inAppChannel,
  keepNames,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { Tracer, createAppHost, createServer } from '@specdesk/server';
import { appFiles, formatDiagnostic, loadSpecDir } from '@specdesk/spec';
import { cliVersion } from './version.js';
import { createPdfRenderer } from '@specdesk/ui/node';
import { issueWords, noticeWords } from './notice-words.js';
import { alertWords } from './alert-words.js';
import { historyWords, watchWords } from './watch-words.js';
import type { CliResult } from './index.js';
import { configText, redactUrl, serveConfig } from './config.js';
import { smtpSender, startLoop, startMailer } from './mail.js';
import { emailWriter } from './emails.js';
import { reportBuilder, reportFile } from './report-mails.js';
import { serveDemo } from './demo.js';
import { followComponents, serveComponents } from './component-build.js';
import { createStudioBackend } from './studio.js';

export const SERVE_USAGE =
  'usage: specdesk serve <dir> [--pglite <path>] [--port <n>] [--host <addr>] [--migrate] [--api-only] [--files <dir>] [--studio [--studio-role <role>]] [--print-config] [--demo]  (settings: docs/site/deploy.md)';

/** The built UI next to the installed @specdesk/ui package, if it was built. */
export function builtUiDir(): string | undefined {
  try {
    const pkg = createRequire(import.meta.url).resolve('@specdesk/ui/package.json');
    const dir = join(dirname(pkg), 'dist-app');
    return existsSync(join(dir, 'index.html')) ? dir : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Attachment storage (D-103): `--files <dir>`, else next to a PGlite data dir
 * (`<path>.files`), in memory for `memory://`, else `./files`.
 */
export function fileStoreFor(files: string | undefined, pglite: string | undefined): FileStore {
  if (files !== undefined) return diskStore(resolve(files));
  if (pglite?.startsWith('memory://')) return memoryStore();
  return diskStore(
    resolve(pglite !== undefined ? `${pglite.replace(/[/\\]+$/, '')}.files` : 'files'),
  );
}

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${SERVE_USAGE.replace('usage: ', '')}`,
});

/** Logs the first error of a background sender, then every 100th, so a down collector does not flood the log. */
function onceLog(what: string): (e: unknown) => void {
  let n = 0;
  return (e) => {
    if (n++ % 100 === 0) console.error(`${what}: ${(e as Error).message} (${n} failure(s))`);
  };
}

export interface Serving {
  result: CliResult;
  /** Stops the server gracefully and closes the database; set while it is running. */
  close?: (graceMs?: number) => Promise<void>;
  /** Demo mode: reset the data now (tests; the schedule calls it too). */
  reset?: () => Promise<void>;
}

/** `specdesk serve <dir>`: serve the app spec as a REST API (D-032). */
export async function serveCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
  opts: { version?: string } = {},
): Promise<Serving> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        pglite: { type: 'string' },
        files: { type: 'string' },
        port: { type: 'string' },
        host: { type: 'string' },
        migrate: { type: 'boolean' },
        'api-only': { type: 'boolean' },
        studio: { type: 'boolean' },
        'studio-role': { type: 'string' },
        'print-config': { type: 'boolean' },
        demo: { type: 'boolean' },
      },
    });
  } catch (e) {
    return { result: usage((e as Error).message.split('\n')[0]!) };
  }
  const [dir, ...extra] = parsed.positionals;
  const config = serveConfig(parsed.values, env);
  if ('error' in config) return { result: usage(config.error) };
  if (parsed.values['print-config'])
    return { result: { code: 0, stdout: configText(config), stderr: '' } };
  if (dir === undefined || extra.length) return { result: usage('serve needs one app directory') };
  if (parsed.values.demo) {
    if (parsed.values.studio) return { result: usage('the studio is off in demo mode') };
    const minutes = Number(env['DEMO_RESET_MINUTES'] ?? 60);
    if (!(minutes >= 0))
      return { result: usage(`invalid DEMO_RESET_MINUTES '${env['DEMO_RESET_MINUTES']}'`) };
    const loaded = await loadSpecDir(dir);
    if (!loaded.model) {
      const lines = loaded.diagnostics.map(formatDiagnostic);
      lines.push(`spec has ${loaded.diagnostics.length} error(s); run specdesk check`);
      return { result: { code: 1, stdout: lines.join('\n'), stderr: '' } };
    }
    const uiDir = parsed.values['api-only'] ? undefined : builtUiDir();
    const componentsDir = uiDir ? await serveComponents(dir, loaded.model, []) : undefined;
    return serveDemo(dir, loaded.model, config, {
      resetMinutes: minutes,
      ...(componentsDir ? { componentsDir } : {}),
      ...(opts.version ? { version: opts.version } : {}),
      ...(uiDir ? { uiDir } : {}),
    });
  }
  if (config.pglite === undefined && !config.databaseUrl) {
    return { result: usage('no database: pass --pglite <path> or set DATABASE_URL') };
  }

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { result: { code: 1, stdout: lines.join('\n'), stderr: '' } };
  }
  const db: Db =
    config.pglite !== undefined
      ? await createPgliteDb(config.pglite)
      : createPgDb(config.databaseUrl!);
  const fail = async (lines: string[]): Promise<Serving> => {
    await db.close();
    return { result: { code: 1, stdout: lines.join('\n'), stderr: '' } };
  };

  const physical = toPhysical(model);
  const notes: string[] = [];
  try {
    // A database from a newer specdesk is left untouched (D-120).
    const platform = await checkPlatformSchema(db);
    if (parsed.values.migrate) {
      const plan = await applyMigration(db, physical, { model });
      const n = planText(plan).length;
      if (n) notes.push(`${n} change(s) applied`);
      if (plan.search) notes.push(...searchIndexText(plan.search));
    } else {
      const plan = await planMigration(db, physical);
      if (plan.ops.length || plan.refused.length) {
        return fail([
          ...planText(plan),
          'database is behind the spec; run specdesk db apply or pass --migrate',
        ]);
      }
      // A label changes without a migration; the history needs the last one (D-371).
      if (platform === PLATFORM_SCHEMA_VERSION) await keepNames(db, model);
    }
  } catch (e) {
    if (e instanceof NewerDatabaseError) return fail([e.message]);
    if (!(e instanceof MigrationError)) throw e;
    return fail([...e.issues.map(formatMigrationIssue), 'nothing applied']);
  }

  const uiDir = parsed.values['api-only'] ? undefined : builtUiDir();
  let componentsDir = uiDir ? await serveComponents(dir, model, notes) : undefined;
  /** Another bundle of the same app: the spec on disk may hold what is not applied yet. */
  let codeOnly = false;
  const files = fileStoreFor(config.filesDir, config.pglite);
  // One tracer for the process, kept across studio reloads (faz-13/03b).
  const tracer = config.tracing
    ? new Tracer({
        url: config.tracing.url,
        serviceName: config.tracing.serviceName ?? model.app.name,
        headers: config.tracing.headers,
        ...(opts.version ? { serviceVersion: opts.version } : {}),
        onError: onceLog('tracing'),
      })
    : undefined;
  const studioRole = parsed.values['studio-role'] ?? 'admin';
  let hooks = await loadHooks(dir, model);
  let routes = await loadRoutes(dir, model);
  const askSender = createAskSender({ env, allowPrivate: config.webhookAllowPrivate ?? false });
  let served = model;
  const backend = createStudioBackend(dir, { db });
  // The studio can migrate the database; the host then serves the new model (D-097).
  const host = await createAppHost(async (h) => {
    if (h.app && !codeOnly) {
      const loaded = await loadSpecDir(dir);
      if (loaded.model) {
        served = loaded.model;
        hooks = await loadHooks(dir, served);
        routes = await loadRoutes(dir, served);
      }
    }
    return createServer({
      db,
      model: served,
      hooks,
      routes,
      askSender,
      files,
      takeOut: { app: () => appFiles(dir), specdesk: cliVersion() },
      pdf: createPdfRenderer(served, dir, config.publicUrl),
      reportFile: reportFile(() => served, dir),
      reportEmail: reportBuilder(db, () => served, dir),
      logLevel: config.logLevel,
      trustProxy: config.trustProxy,
      queryTimeout: config.queryTimeout,
      emailOutbox: config.mail !== undefined,
      noticeWords: noticeWords(served),
      issueWords: issueWords(served),
      alertWords: alertWords(served),
      emailLinks: config.mail !== undefined && config.publicUrl !== undefined,
      secureCookies: config.publicUrl?.startsWith('https://') ?? false,
      ...(config.oidc ? { oidc: { ...config.oidc, publicUrl: config.publicUrl! } } : {}),
      ...(config.passwordLogin ? {} : { passwordLogin: false }),
      ...(config.secretKey ? { secretKey: config.secretKey } : {}),
      ...(config.metrics ? { metrics: config.metrics } : {}),
      ...(tracer ? { tracer } : {}),
      ...(opts.version ? { version: opts.version } : {}),
      ...(uiDir ? { uiDir } : {}),
      ...(componentsDir ? { componentsDir } : {}),
      ...(existsSync(join(dir, 'assets')) ? { assetsDir: resolve(dir, 'assets') } : {}),
      packageAssets: packageAssets(dir),
      ...(parsed.values.studio
        ? {
            studio: {
              backend,
              role: studioRole,
              onApplied: () => h.reload(),
              // Views, pages and the menu go live at once when the database needs no change.
              onWritten: async () => {
                if (!(await backend.plan!(undefined)).pending) await h.reload();
              },
            },
          }
        : {}),
    });
  });
  const unfollow = componentsDir
    ? followComponents(
        dir,
        () => served,
        componentsDir,
        async (built) => {
          componentsDir = built;
          codeOnly = true;
          await host.reload().finally(() => (codeOnly = false));
        },
      )
    : undefined;
  // Scheduled jobs (D-078): every serve process ticks; the lease lets one run a due job.
  // Scheduled backups (faz-13/02) are a system job: the same lease, one process writes.
  const backup = config.backup;
  // Background work runs in its own spans, with its statements inside (faz-14/04b).
  const workDb = tracer ? tracer.wrapDb(db) : db;
  const trace = tracer ? { trace: tracer.trace } : {};
  // Records deleted longer ago than app.yaml keep_deleted (faz-21/02a).
  const purge = purgeJob(workDb, model, {
    files,
    onDone: (n) => console.log(`purge: ${n} deleted record(s) removed for good`),
  });
  // Files of saves that ended halfway (faz-32/09): now, for the server before this one, and hourly.
  const leftovers = filesJob(workDb, files, (n) =>
    console.log(`files: ${n} file(s) without a record removed`),
  );
  void Promise.resolve(leftovers.run(new Date())).catch((e: unknown) =>
    console.error(`files: ${(e as Error).message}`),
  );
  const notifier = () =>
    createNotifier(
      config.mail ? [inAppChannel, emailChannel(noticeWords(served))] : [inAppChannel],
    );
  const runner = createJobRunner({
    db: workDb,
    ...trace,
    model,
    jobs: await loadJobs(dir, model),
    hooks,
    system: [
      // Overdue assignment reminders (faz-15/02a), by email too when mail is set up.
      assignmentReminders(workDb, model, {
        notifier: notifier(),
      }),
      ...(purge ? [purge] : []),
      leftovers,
      // Files with everything of an organisation, after their two days (faz-26/05b).
      takeOutsJob(workDb, model.app.name, files),
      // Records whose keeping time is over, where an admin turned it on (faz-26/04).
      keepingJob(workDb, () => served, {
        files,
        onDone: (n) =>
          console.log(`keeping: ${n.erased} record(s) erased, ${n.deleted} deleted for good`),
      }),
      // Records that come back (faz-23/03).
      repeatsJob(
        workDb,
        () => served,
        () => ({
          hooks,
          notifier: notifier(),
        }),
      ),
      // Notices before and after the dates of records (faz-24/02).
      remindersJob(workDb, () => served, notifier()),
      // Numbers of reports that pass their limit (faz-31/07a).
      watchesJob(workDb, () => served, {
        notifier: notifier(),
        say: watchWords(() => served),
      }),
      // Was the history changed in the database itself (faz-35/07).
      historyJob(workDb, model.app.name, {
        notifier: notifier(),
        say: historyWords(() => served),
        onFound: (n) =>
          console.error(`history: ${n} record(s) changed in the database; run specdesk db verify`),
      }),
      // Reports people asked for by email (faz-21/03).
      ...(config.mail
        ? [
            reportMailsJob(
              workDb,
              model.app,
              reportBuilder(workDb, () => served, dir),
            ),
          ]
        : []),
      ...(backup
        ? [
            scheduledBackup(workDb, model, {
              ...backup,
              files,
              ...(opts.version ? { specdesk: opts.version } : {}),
              onDone: (file, r, removed) =>
                console.log(
                  `backup: ${file} (${r.rows} rows, ${r.files} files)${removed.length ? `; removed ${removed.length} old` : ''}`,
                ),
            }),
          ]
        : []),
    ],
  });
  if (config.mail) await alignReportMails(db, model.app);
  runner.start();
  // Notification emails (faz-11/01): queued in the outbox, sent by every serve process.
  const sender = config.mail ? smtpSender(config.mail) : undefined;
  const mailer = sender
    ? startMailer(workDb, sender, {
        ...trace,
        ...(config.publicUrl ? { publicUrl: config.publicUrl } : {}),
        before: () =>
          writeDueEmails(workDb, served, emailWriter(served, dir, config.publicUrl), {
            perHour: config.emailsPerHour,
          }),
        onError: (e) => console.error(`mail: ${(e as Error).message}`),
      })
    : undefined;
  // Outgoing webhooks (faz-11/02): queued with the change, POSTed by every serve process.
  const hookLoop = model.app.webhooks?.length
    ? startLoop(
        () =>
          drainWebhooks(workDb, model, {
            env,
            ...trace,
            ...(tracer ? { traceparent: () => tracer.traceparent() } : {}),
            allowPrivate: config.webhookAllowPrivate ?? false,
          }),
        { onError: (e) => console.error(`webhooks: ${(e as Error).message}`) },
      )
    : undefined;
  if (model.app.webhooks?.length)
    notes.push(`webhooks: ${model.app.webhooks.map((w) => w.name).join(', ')}`);
  for (const s of model.app.servers ?? []) {
    const unset = missingEnv(s, env);
    notes.push(
      `server asked by routes: ${s.name}${unset.length ? ` (${unset.join(', ')} not set: no answers)` : ''}`,
    );
  }
  if (config.mail) notes.push(`mail: ${redactUrl(config.mail.url)} from ${config.mail.from}`);
  if (backup) notes.push(`backups: ${backup.dir} (${backup.cron} UTC, keep ${backup.keep})`);
  if (model.app.keep_deleted !== undefined)
    notes.push(`deleted records: removed after ${model.app.keep_deleted} days`);
  if (config.oidc)
    notes.push(
      `sign-in: ${config.oidc.name} (${config.oidc.issuer})${config.passwordLogin ? '' : ', passwords off'}`,
    );
  if (!config.mail) {
    const queued = await queuedEmails(db);
    if (queued) notes.push(`warning: ${queued} queued email(s) wait; SMTP_URL is not set`);
  }
  const address = await host.listen(config.port, config.host);
  const objects = model.objects.length;
  const v = opts.version ? ` ${opts.version}` : '';
  notes.unshift(`serving ${model.app.name}${v} (${objects} objects) on ${address}/api/v1`);
  notes.push(
    uiDir ? `UI on ${address}/` : 'no UI (build it: pnpm --filter @specdesk/ui build:app)',
  );
  if (config.tracing) notes.push(`tracing: ${config.tracing.url}`);
  if (config.metrics)
    notes.push(`metrics: ${address}/metrics${config.metrics.token ? ' (bearer token)' : ''}`);
  if (parsed.values.studio)
    notes.push(`studio API on ${address}/api/v1/_studio (role ${studioRole})`);
  if (model.app.jobs?.length)
    notes.push(
      `jobs: ${model.app.jobs.map((j) => `${j.name} (${j.cron} ${model.app.timezone ?? 'UTC'})`).join(', ')}`,
    );
  return {
    result: { code: 0, stdout: notes.join('\n'), stderr: '' },
    // Graceful shutdown (D-119): drain requests and the running job, then close the pool.
    close: async (graceMs?: number) => {
      unfollow?.();
      await Promise.all([runner.stop(), host.close(graceMs), mailer?.stop(), hookLoop?.stop()]);
      await backend.close?.();
      await tracer?.close();
      sender?.close();
      await db.close();
    },
  };
}
