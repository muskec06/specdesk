// SPDX-License-Identifier: AGPL-3.0-or-later
/** No parameter in vain (D-415): what a route does not know it refuses, and nothing is done. */
import {
  applyMigration,
  createPlatform,
  memoryStore,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';
import { API_PREFIX } from './constants.js';
import { queryParams } from './query-params.js';
import { routesOf } from './testing.js';

const { model } = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: plant\nroles: [clerk]\nsignals: { heat: { type: int, of: meter, write: [clerk] } }\nroutes:\n  peek: { method: get, roles: [clerk], takes: { day: date, sure: bool }, gives: { name: text }, many: true }\n  put_in: { method: post, roles: [clerk], takes: { sure: bool }, gives: { id: { type: link, to: meter } } }\n',
  },
  {
    path: 'objects/meter.yaml',
    text: `object: meter
fields:
  serial: { type: text, unique: true, required: true }
  within: { type: link, to: meter }
  photo: attachment
permissions: { clerk: all }
`,
  },
  { path: 'hooks/_routes.ts', text: 'export const peek = 1;\nexport const put_in = 1;\n' },
  {
    path: 'views/meter.yaml',
    text: "object: meter\nviews:\n  all: { type: tree, parent: within }\n  by: { type: report, group_by: [serial], measures: ['count'] }\n",
  },
]);
let db: Db;
let app: FastifyInstance;
let token = '';
const call = async (method: string, path: string, body?: string, type = 'text/csv') => {
  const r = await app.inject({
    method: method as 'GET',
    url: `${API_PREFIX}${path}`,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': type }),
    },
    ...(body === undefined ? {} : { payload: body }),
  });
  let said: unknown = r.body;
  try {
    said = JSON.parse(r.body);
  } catch {
    // A file.
  }
  return {
    status: r.statusCode,
    body: said as { data: unknown; errors?: Record<string, string>[] },
  };
};
const serials = async () =>
  ((await call('GET', '/meter?sort=serial')).body.data as { serial: string }[]).map(
    (r) => r.serial,
  );

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model!), { model: model! });
  const platform = createPlatform(db);
  const tenant = await platform.createTenant('A');
  const user = await platform.createUser({
    email: 'a@x.test',
    password: 'long-enough-1',
  });
  await platform.addMember(tenant.id, user.id, ['clerk', 'admin']);
  const file = () => Promise.resolve(new Uint8Array());
  app = await createServer({
    db,
    model: model!,
    files: memoryStore(),
    secretKey: 'a key for this test only, 32 characters',
    pdf: file as never,
    reportFile: file as never,
    takeOut: { app: () => [], specdesk: '0' },
  });
  await app.ready();
  const r = await app.inject({
    method: 'POST',
    url: `${API_PREFIX}/_auth/login`,
    payload: { email: 'a@x.test', password: 'long-enough-1' },
  });
  const b = r.json<{ token?: string; data?: { token: string } }>();
  token = b.token ?? b.data!.token;
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

it('a misspelt import says so and writes nothing', async () => {
  const csv = 'serial\nM-1\n';
  const wrong = await call('POST', '/meter/_import?key=serial', csv);
  expect(wrong.status).toBe(400);
  expect(wrong.body.errors![0]).toMatchObject({
    target: 'key',
    code: 'AP010',
    message: "unknown parameter 'key'; nothing was done",
    hint: 'there are: dry_run, upsert, file, sheet, under_way',
  });
  const near = await call('POST', '/meter/_import?dryrun=true', csv);
  expect(near.body.errors![0]!['hint']).toMatch(/^did you mean 'dry_run'\?; there are: /);
  expect(await call('POST', '/meter/_import?dry_run=maybe', csv)).toMatchObject({
    status: 400,
    body: { errors: [{ target: 'dry_run', hint: 'dry_run=true or dry_run=false' }] },
  });
  expect((await call('POST', '/meter/_import?dry_run=', csv)).status).toBe(400);
  expect(await serials()).toEqual([]);
});

it('1 and 0 are yes and no', async () => {
  const csv = 'serial\nM-1\n';
  const dry = await call('POST', '/meter/_import?dry_run=1', csv);
  expect(dry).toMatchObject({ status: 200, body: { data: { ok: true, dryRun: true } } });
  expect(await serials()).toEqual([]);
  const wet = await call('POST', '/meter/_import?dry_run=0&upsert=serial', csv);
  expect(wet).toMatchObject({ status: 200, body: { data: { ok: true, inserted: 1 } } });
  expect(await serials()).toEqual(['M-1']);
});

it('every route refuses a parameter nobody described, and takes those that are', async () => {
  const known = queryParams(model!);
  const taken: string[] = [];
  const unsaid: string[] = [];
  for (const route of routesOf(app)) {
    const [method, path] = route.split(' ') as [string, string];
    if (path === '/_auth/oidc/callback') continue;
    const url = path
      .replace(':object', 'meter')
      .replace(':view', 'by')
      .replace(':field', path.includes('_tree') ? 'within' : 'photo')
      .replace(/:\w+/g, '01a2d4a5-2462-7000-a8cd-fb6512fe1d6c');
    const r = await call(method, `${url}?nosuch=1`);
    const e = r.body.errors?.[0];
    if (!(e && (e['target'] === 'nosuch' || /nosuch/.test(e['message'] ?? ''))))
      taken.push(`${route}: ${r.status} ${JSON.stringify(e)}`);
    if (path === '/_live') continue; // A stream has no end.
    const own = known.get(`${method} ${path.replace(/:\w+/g, '*')}`);
    for (const p of own?.values() ?? []) {
      const ok = await call(method, `${url}?${p.name}=1`);
      if (ok.body.errors?.[0]?.['code'] === 'AP010') unsaid.push(`${route} ${p.name}`);
    }
  }
  expect(taken).toEqual([]);
  expect(unsaid).toEqual([]);
}, 60_000);

it('a person without an account is told of the sign-in first', async () => {
  const r = await app.inject({ url: `${API_PREFIX}/meter/_imports?nosuch=1` });
  expect(r.statusCode).toBe(401);
});
