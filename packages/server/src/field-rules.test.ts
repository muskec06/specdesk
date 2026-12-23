// SPDX-License-Identifier: AGPL-3.0-or-later
/** Field permissions over HTTP (faz-17/04b2, D-196). */
import {
  applyMigration,
  createPlatform,
  memoryStore,
  purgeDeleted,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: x\nroles: [guest, agent]\n' },
  {
    path: 'objects/doc.yaml',
    text: `object: doc
fields:
  title: text
  cost: { type: int, read: [agent] }
  level: { type: int, write: [agent] }
  proof: { type: attachment, read: [agent] }
  state: { type: select, options: [open, done], default: open, readonly: true }
permissions:
  guest: all
  agent: all
workflow:
  field: state
  transitions:
    finish: { from: open, to: done, require: [level] }
`,
  },
  {
    path: 'views/doc.yaml',
    text: "object: doc\nviews:\n  sums: { type: report, group_by: title, measures: ['sum:cost'] }\n",
  },
]).model!;

let db: Db;
let app: FastifyInstance;
const store = memoryStore();
const tokens: Record<string, string> = {};

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const role of ['guest', 'agent']) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    tokens[role] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  }
  app = await createServer({ db, model, files: store });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = (as: string, method: 'GET' | 'POST' | 'DELETE', url: string, body?: object) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(body ? { payload: body } : {}),
  });

it('answers the app, records and queries without the field', async () => {
  const made = await call('agent', 'POST', '/doc', { title: 'A', cost: 987654321, level: 1 });
  const id = (made.json() as { data: { id: string } }).data.id;

  const spec = await call('guest', 'GET', '/_spec');
  expect(spec.body).not.toMatch(/cost|proof|sums/);
  expect((await call('agent', 'GET', '/_spec')).json()).toEqual(JSON.parse(JSON.stringify(model)));

  for (const url of [`/doc/${id}`, '/doc', '/doc?format=csv', `/doc/${id}/_timeline`]) {
    const r = await call('guest', 'GET', url);
    expect([url, r.statusCode]).toEqual([url, 200]);
    expect(r.body).not.toMatch(/987654321|cost/i);
  }
  for (const url of ['/doc?cost=987654321', '/doc?sort=cost', '/doc/_aggregate?sum=cost'])
    expect([url, (await call('guest', 'GET', url)).statusCode]).toEqual([url, 422]);
  // To them there is no such report.
  expect((await call('guest', 'GET', '/_reports/doc/sums')).statusCode).toBe(404);
  expect((await call('agent', 'GET', '/_reports/doc/sums')).statusCode).toBe(200);

  const refused = await call('guest', 'POST', '/doc', { title: 'B', level: 2 });
  expect(refused.statusCode).toBe(422);
  expect(refused.json()).toMatchObject({ errors: [{ target: 'doc.level', code: 'DV009' }] });
});

it('saves values with a transition, under the same field rules', async () => {
  const made = await call('guest', 'POST', '/doc', { title: 'T' });
  const id = (made.json() as { data: { id: string } }).data.id;
  const finish = (as: string, values: unknown) =>
    call(as, 'POST', `/doc/${id}/_transition/finish`, { version: 1, values });
  expect((await finish('guest', { level: 3 })).json()).toMatchObject({
    errors: [{ target: 'doc.level', code: 'DV009' }],
  });
  expect((await finish('agent', 'x')).json()).toMatchObject({ errors: [{ code: 'AP002' }] });
  expect((await finish('agent', { level: 3 })).json()).toMatchObject({
    data: { state: 'done', level: 3, version: 3 },
  });
});

it('removes the files of fields the caller of the delete cannot read', async () => {
  const made = await call('agent', 'POST', '/doc', { title: 'F' });
  const id = (made.json() as { data: { id: string } }).data.id;
  const up = await app.inject({
    method: 'POST',
    url: `/api/v1/doc/${id}/files/proof?name=a.txt`,
    headers: { authorization: `Bearer ${tokens['agent']}`, 'content-type': 'text/plain' },
    payload: 'hi',
  });
  expect(up.statusCode).toBe(201);
  expect(store.keys()).toHaveLength(1);
  expect((await call('guest', 'DELETE', `/doc/${id}`)).statusCode).toBe(204);
  // They stay for a restore, and go when the record goes for good (D-227).
  expect(store.keys()).toHaveLength(1);
  expect(await purgeDeleted(db, model, new Date(Date.now() + 60_000), store)).toBe(1);
  expect(store.keys()).toEqual([]);
});
