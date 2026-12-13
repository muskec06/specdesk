// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Starts the real server (PGlite, examples/purchasing) on a free port for the UI scenario tests.
 * Runs in Node (vitest globalSetup): PGlite does not run inside the jsdom test environment.
 */
import { resolve } from 'node:path';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  loadHooks,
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

  const app = await createServer({ db, model, hooks: await loadHooks(dir, model) });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  project.provide('apiUrl', address);
  return async () => {
    await app.close();
    await db.close();
  };
}
