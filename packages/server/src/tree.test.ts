// SPDX-License-Identifier: AGPL-3.0-or-later
/** Tree levels over HTTP (faz-22/04), and that no way of writing makes a loop. */
import {
  applyMigration,
  createPlatform,
  ensurePlatformSchema,
  testDb,
  toPhysical,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: co\nroles: [boss]\n' },
  {
    path: 'objects/unit.yaml',
    text: 'object: unit\ntitle_field: name\nfields:\n  name: { type: text, required: true, unique: true }\n  part_of: { type: link, to: unit }\npermissions: { boss: all }\n',
  },
  {
    path: 'views/unit.yaml',
    text: 'object: unit\nviews:\n  units: { type: tree, parent: part_of }\n',
  },
]).model!;

let db: Awaited<ReturnType<typeof testDb>>;
let app: Awaited<ReturnType<typeof createServer>>;
let token: string;
beforeAll(async () => {
  db = await testDb();
  await ensurePlatformSchema(db);
  await applyMigration(db, toPhysical(model));
  const platform = createPlatform(db);
  const tenant = await platform.createTenant('Co');
  const user = await platform.createUser({ email: 'boss@x.test' });
  await platform.addMember(tenant.id, user.id, ['boss']);
  token = (await platform.issueToken(tenant.id, user.id, { kind: 'api_key' })).token;
  app = await createServer({ db, model });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  });
  return { status: r.statusCode, body: r.json() };
};

it('serves one level and refuses a loop', async () => {
  const add = async (name: string, part_of?: string) =>
    (await call('POST', '/unit', { name, part_of })).body.data;
  const a = await add('a');
  const b = await add('b', a.id);
  await add('c', b.id);
  const top = await call('GET', '/unit/_tree/part_of?sort=name');
  expect(top.body).toMatchObject({ total: 1, data: [{ name: 'a' }], children: { [a.id]: 1 } });
  const under = await call('GET', `/unit/_tree/part_of?under=${a.id}`);
  expect(under.body.data.map((d: { name: string }) => d.name)).toEqual(['b']);
  expect((await call('GET', '/unit/_tree/part_of?under=x')).status).toBeLessThan(500);
  expect((await call('GET', '/unit/_tree/name')).status).toBe(400);

  const loop = await call('PATCH', `/unit/${a.id}`, { version: a.version, part_of: b.id });
  expect([loop.status, loop.body.errors[0].code, loop.body.errors[0].target]).toEqual([
    422,
    'DV025',
    'unit.part_of',
  ]);
});
