// SPDX-License-Identifier: AGPL-3.0-or-later
/** `_parts`: a record saved with what belongs to it, over the API (faz-47/02b). */
import { applyMigration, createPlatform, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const loaded = loadSpec(
  Object.entries({
    'app.yaml': 'app: bureau\n',
    'objects/job.yaml':
      'object: job\nfields: { name: { type: text, required: true } }\npermissions: { clerk: all }\n',
    'objects/line.yaml': `object: line
fields:
  text: { type: text, required: true }
  job: { type: link, to: job, required: true, belongs: true }
permissions: { clerk: all }
`,
  }).map(([path, text]) => ({ path, text })),
);
let db: Db;
let app: FastifyInstance;
let token: string;
let agent: string;

beforeAll(async () => {
  const model = loaded.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'a@example.test' });
  await pf.addMember(t.id, u.id, ['clerk']);
  token = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
  agent = (await pf.issueToken(t.id, u.id, { kind: 'api_key', agent: true })).token;
  app = await createServer({ db, model });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (method: 'GET' | 'POST' | 'PATCH', url: string, body?: object, as = token) => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${as}` },
    ...(body ? { payload: body } : {}),
  });
  return { status: r.statusCode, body: r.json<Record<string, unknown>>() };
};
const said = (r: { body: Record<string, unknown> }) =>
  (r.body['errors'] as { target: string; code: string; text?: string }[]).map(
    (e) => `${e.target} ${e.code}`,
  );

it('makes and changes both with one request', async () => {
  const made = await call('POST', '/job', { name: 'A', _parts: { line: [{ text: 'x' }] } });
  expect(made.status).toBe(201);
  const { id, version } = made.body['data'] as { id: string; version: number };
  const changed = await call('PATCH', `/job/${id}`, { version, _parts: { line: [{ text: 'y' }] } });
  expect(changed.status).toBe(200);
  const lines = await call('GET', `/line?job=${id}&sort=text`);
  expect((lines.body['data'] as { text: string }[]).map((l) => l.text)).toEqual(['x', 'y']);
});

it('tells the wrong rows, and keeps nothing', async () => {
  const r = await call('POST', '/job', {
    name: 'B',
    _parts: { line: [{ text: 'x' }, {}, { text: '' }] },
  });
  expect(r.status).toBe(422);
  expect(said(r)).toEqual(['line[1].text DV001', 'line[2].text DV001']);
  expect((await call('GET', '/job?name=B')).body['total']).toBe(0);
});

it('refuses what is no list of rows, and agents as everywhere', async () => {
  for (const _parts of [[], { line: {} }, { line: [1] }, { line: [{ _delete: true }] }])
    expect(said(await call('POST', '/job', { name: 'C', _parts }))).toEqual(['job._parts AP001']);
  const many = { line: Array.from({ length: 501 }, () => ({ text: 'x' })) };
  expect((await call('POST', '/job', { name: 'C', _parts: many })).status).toBe(400);
  expect(said(await call('POST', '/job', { name: 'C', _parts: { job: [{}] } }))).toEqual([
    'job._parts DA001',
  ]);
  const r = await call('POST', '/job', { name: 'C', _parts: { line: [] } }, agent);
  expect(r.status).toBe(403);
});

it('stands in the OpenAPI document', async () => {
  const doc = (await call('GET', '/openapi.json')).body as unknown as {
    components: { schemas: Record<string, { properties: Record<string, object> }> };
  };
  const s = doc.components.schemas;
  expect(s['JobInput']!.properties['_parts']).toMatchObject({ properties: { line: {} } });
  expect(s['JobPatch']!.properties['_parts']).toBeDefined();
  expect(s['LineInput']!.properties['_parts']).toBeUndefined();
});
