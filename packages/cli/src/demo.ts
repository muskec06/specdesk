// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk serve <dir> --demo` (D-123): the app on an in-memory database with sample data
 * and one demo user per role, reset on a schedule. No studio, keys, email or jobs.
 */
import {
  applyMigration,
  createPgliteDb,
  createPlatform,
  createRecordService,
  loadHooks,
  createAskSender,
  loadRoutes,
  memoryStore,
  ident,
  sampleData,
  sql,
  toPhysical,
  type Db,
  type FileStore,
  sealAudit,
} from '@specdesk/core';
import { createAppHost, createServer } from '@specdesk/server';
import type { SpecModel } from '@specdesk/spec';
import { createPdfRenderer } from '@specdesk/ui/node';
import { existsSync } from 'node:fs';
import { followComponents } from './component-build.js';
import { packageAssets } from './package-assets.js';
import { join, resolve } from 'node:path';
import { alertWords } from './alert-words.js';
import { reportFile } from './report-mails.js';
import type { ServeConfig } from './config.js';
import type { Serving } from './serve.js';

export interface DemoData {
  db: Db;
  files: FileStore;
  tenantId: string;
  /** Role → demo user id. */
  users: Record<string, string>;
}

/** A fresh demo: migrated in-memory database, one user per role, sample records. */
export async function seedDemo(
  model: SpecModel,
  opts: { perObject?: number; seed?: number } = {},
): Promise<DemoData> {
  const db = await createPgliteDb('memory://');
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenant = await pf.createTenant(model.app.company?.name ?? `${model.app.name} demo`);
  const users: Record<string, string> = {};
  for (const role of model.app.roles) {
    const label = role.replace(/_/g, ' ');
    const u = await pf.createUser({
      email: `${role.replace(/_/g, '-')}@demo.example`,
      full_name: `Demo ${label[0]!.toUpperCase()}${label.slice(1)}`,
    });
    await pf.addMember(tenant.id, u.id, [role]);
    users[role] = u.id;
  }
  const records = createRecordService(db, model);
  const first = Object.values(users)[0];
  const physical = toPhysical(model);
  const tableOf = (object: string) =>
    ident(physical.schema, physical.tables.find((t) => t.name === object && !t.parent)!.name);
  await sampleData(
    records,
    model,
    { tenantId: tenant.id, ...(first ? { userId: first } : {}) },
    {
      perObject: opts.perObject ?? 12,
      seed: opts.seed ?? 1,
      now: new Date(),
      users: Object.values(users),
      userOf: (roles) => users[roles.find((r) => users[r]) ?? ''],
      history: async (object, id, at) => {
        await db.query(sql`UPDATE ${tableOf(object)} SET created_at = ${at} WHERE id = ${id}`);
      },
    },
  );
  // The activity follows the same story: made, then changed a few hours apart.
  for (const o of model.objects)
    await db.query(sql`UPDATE sd_core.audit a SET at = x.at FROM (
      SELECT b.id, least(now(), r.created_at +
        (row_number() OVER (PARTITION BY b.record_id ORDER BY b.at) - 1) * interval '7 hours') AS at
      FROM sd_core.audit b JOIN ${tableOf(o.name)} r ON r.id = b.record_id
      WHERE b.object = ${o.name}) x WHERE x.id = a.id`);
  await sealAudit(db);
  return { db, files: memoryStore(), tenantId: tenant.id, users };
}

export async function serveDemo(
  dir: string,
  model: SpecModel,
  config: ServeConfig,
  opts: { version?: string; uiDir?: string; componentsDir?: string; resetMinutes: number },
): Promise<Serving> {
  let data = await seedDemo(model);
  const hooks = await loadHooks(dir, model);
  const routes = await loadRoutes(dir, model);
  const every = opts.resetMinutes * 60_000;
  let nextReset = every > 0 ? new Date(Date.now() + every) : undefined;
  let componentsDir = opts.componentsDir;
  const host = await createAppHost(async () =>
    createServer({
      db: data.db,
      model,
      hooks,
      routes,
      askSender: createAskSender({ allowPrivate: config.webhookAllowPrivate ?? false }),
      files: data.files,
      pdf: createPdfRenderer(model, dir, config.publicUrl),
      reportFile: reportFile(() => model, dir),
      alertWords: alertWords(model),
      logLevel: config.logLevel,
      trustProxy: config.trustProxy,
      queryTimeout: config.queryTimeout,
      secureCookies: config.publicUrl?.startsWith('https://') ?? false,
      demo: { tenantId: data.tenantId, users: data.users, resetsAt: () => nextReset },
      ...(opts.version ? { version: opts.version } : {}),
      ...(opts.uiDir ? { uiDir: opts.uiDir } : {}),
      ...(componentsDir ? { componentsDir } : {}),
      ...(existsSync(join(dir, 'assets')) ? { assetsDir: resolve(dir, 'assets') } : {}),
      packageAssets: packageAssets(dir),
    }),
  );
  const unfollow = componentsDir
    ? followComponents(
        dir,
        () => model,
        componentsDir,
        async (built) => {
          componentsDir = built;
          await host.reload();
        },
      )
    : undefined;
  // Reset: build the next demo, switch requests to it, close the old database a bit later.
  let resetting: Promise<void> | undefined;
  const reset = async () => {
    const old = data;
    data = await seedDemo(model);
    nextReset = new Date(Date.now() + every);
    await host.reload();
    setTimeout(() => void old.db.close(), 5_000).unref();
  };
  const timer =
    every > 0
      ? setInterval(() => {
          resetting ??= reset().finally(() => (resetting = undefined));
        }, every)
      : undefined;
  timer?.unref();

  const address = await host.listen(config.port, config.host);
  const roles = Object.keys(data.users).join(', ');
  const notes = [
    `demo of ${model.app.name}${opts.version ? ` ${opts.version}` : ''} on ${address}/api/v1 (in-memory data)`,
    `demo users: ${roles}; sign in with POST /api/v1/_demo/login {"role": "<role>"}`,
    every > 0 ? `resets every ${opts.resetMinutes} min` : 'no reset (DEMO_RESET_MINUTES=0)',
    opts.uiDir ? `UI on ${address}/` : 'no UI (build it: pnpm --filter @specdesk/ui build:app)',
  ];
  return {
    result: { code: 0, stdout: notes.join('\n'), stderr: '' },
    close: async (graceMs?: number) => {
      unfollow?.();
      if (timer) clearInterval(timer);
      await resetting;
      await host.close(graceMs);
      await data.db.close();
    },
    reset,
  };
}
