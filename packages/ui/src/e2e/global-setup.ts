// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Starts the real server (PGlite, examples/purchasing) on a free port for the UI scenario tests.
 * Runs in Node (vitest globalSetup): PGlite does not run inside the jsdom test environment.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  applyMigration,
  createPgliteDb,
  ensurePlatformSchema,
  createPlatform,
  createRecordService,
  loadHooks,
  loadRoutes,
  testDb,
  toPhysical,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import type { TestProject } from 'vitest/node';
import { PASSWORD, USERS } from './users.js';

declare module 'vitest' {
  export interface ProvidedContext {
    apiUrl: string;
    /** `serve --studio` on a copy of the example (studio role: buyer). */
    studioUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const dir = resolve(import.meta.dirname, '../../../../examples/purchasing');
  const model = (await loadSpecDir(dir)).model!;
  const db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('Example Co');
  for (const [email, full_name, role] of USERS) {
    const u = await pf.createUser({ email, full_name, password: PASSWORD });
    await pf.addMember(tenant.id, u.id, [role]);
  }
  const svc = createRecordService(db, model);
  const admin = { tenantId: tenant.id };
  await svc.insert(admin, 'supplier', { supplier_name: 'Acme Tools' });
  await svc.insert(admin, 'supplier', { supplier_name: 'Bolt & Co' });
  await svc.insert(admin, 'item', { item_code: 'B-10', item_name: 'Bolt M10' });
  await svc.insert(admin, 'item', { item_code: 'N-8', item_name: 'Nut M8', unit: 'kg' });
  const hat = { item_code: 'H-1', item_name: 'Hard hat', last_price: '12.50' };
  await svc.insert(admin, 'item', hat, { system: true });

  const app = await createServer({
    db,
    model,
    hooks: await loadHooks(dir, model),
    routes: await loadRoutes(dir, model),
  });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  project.provide('apiUrl', address);
  const studio = await studioServer();
  project.provide('studioUrl', studio.url);
  return async () => {
    await app.close();
    await db.close();
    await studio.close();
  };
}

/**
 * The CLI's `serve --studio` (files on disk, plan/apply, live reload) on a copy of the example.
 * The CLI depends on the UI package, so it is loaded by path, not as a dependency.
 */
async function studioServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const root = mkdtempSync(join(tmpdir(), 'specdesk-studio-e2e-'));
  const dir = join(root, 'app');
  cpSync(resolve(import.meta.dirname, '../../../../examples/purchasing'), dir, {
    recursive: true,
    filter: (src) => !/node_modules|tsconfig\.json$/.test(src),
  });
  const data = join(root, 'pg');
  const db = await createPgliteDb(data);
  await ensurePlatformSchema(db);
  const model = (await loadSpecDir(dir)).model!;
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('Studio Co');
  const u = await pf.createUser({
    email: 'sam@example.com',
    full_name: 'Sam Studio',
    password: PASSWORD,
  });
  await pf.addMember(tenant.id, u.id, ['buyer']);
  await db.close();
  const cli = resolve(import.meta.dirname, '../../../cli/src/serve.ts');
  const { serveCommand } = (await import(/* @vite-ignore */ cli)) as {
    serveCommand: (args: string[]) => Promise<{
      result: { code: number; stdout: string };
      close?: () => Promise<void>;
    }>;
  };
  const s = await serveCommand([
    dir,
    '--pglite',
    data,
    '--port',
    '0',
    '--api-only',
    '--studio',
    '--studio-role',
    'buyer',
  ]);
  if (s.result.code !== 0) throw new Error(s.result.stdout);
  const url = s.result.stdout
    .split('\n')[0]!
    .split(' on ')[1]!
    .replace(/\/api\/v1$/, '');
  return {
    url,
    close: async () => {
      await s.close?.();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
