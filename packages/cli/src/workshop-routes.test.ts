// SPDX-License-Identifier: AGPL-3.0-or-later
/** The two routes of examples/workshop (D-420), loaded from its files and asked over HTTP. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  loadHooks,
  loadRoutes,
  testDb,
  toPhysical,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const APP = resolve(import.meta.dirname, '../../../examples/workshop');

it('tells what to repair first, and writes a task for a whole hall', async () => {
  const model = (await loadSpecDir(APP)).model!;
  const db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const platform = createPlatform(db);
  const tenantId = (await platform.createTenant('Plant')).id;
  const svc = createRecordService(db, model);
  const machine: Record<string, string> = {};
  for (const [name, hall] of [
    ['Lathe', 'north'],
    ['Mill', 'north'],
    ['Press', 'south'],
  ])
    machine[name!] = (await svc.insert({ tenantId }, 'machine', { name, hall })).id;
  for (const [name, title, weight] of [
    ['Lathe', 'Hums', 'runs'],
    ['Lathe', 'Leaks', 'slow'],
    ['Press', 'Stuck', 'stops'],
  ])
    await svc.insert({ tenantId }, 'fault', { title, weight, machine: machine[name!] });
  const app = await createServer({
    db,
    model,
    hooks: await loadHooks(APP, model),
    routes: await loadRoutes(APP, model),
  });
  const ask = async (role: string, method: 'GET' | 'POST', path: string, payload?: object) => {
    const u = await platform.createUser({ email: `${Math.random()}@x.test` });
    await platform.addMember(tenantId, u.id, [role]);
    const { token } = await platform.issueToken(tenantId, u.id, { kind: 'session' });
    const r = await app.inject({
      method,
      url: `/api/v1/_app/${path}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
    return r.json<{ data?: unknown; errors?: { target: string; code: string }[] }>();
  };
  const row = { days: 0, fault: expect.any(String) as string };
  expect((await ask('fitter', 'GET', 'next_repairs')).data).toEqual([
    { ...row, machine: machine['Press'], name: 'Press', open: 1, worst: 'stops' },
    { ...row, machine: machine['Lathe'], name: 'Lathe', open: 2, worst: 'slow' },
  ]);
  expect((await ask('fitter', 'GET', 'next_repairs?hall=north&limit=1')).data).toHaveLength(1);

  const task = { hall: 'north', title: 'Leaks' };
  expect((await ask('fitter', 'POST', 'inspect_hall', task)).errors![0]!.code).toBe('PE001');
  expect(
    (await ask('chief', 'POST', 'inspect_hall', { ...task, due: '2001-01-01' })).errors,
  ).toEqual([expect.objectContaining({ target: 'inspect_hall.due', code: 'WS001' })]);
  expect((await ask('chief', 'POST', 'inspect_hall', task)).data).toEqual({ written: 1, there: 1 });
  expect((await ask('chief', 'POST', 'inspect_hall', task)).data).toEqual({ written: 0, there: 2 });
  await app.close();
  await db.close();
}, 30_000);
