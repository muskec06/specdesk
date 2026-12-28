// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  applyMigration,
  createIntegrations,
  createPlatform,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: `app: plant
roles: [chief, sensor, guest]
signals:
  temperature: { type: decimal, of: machine, read: [chief], write: [sensor] }
  queue: { type: int, read: [chief], write: [sensor] }
`,
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\nfields: { name: text }\npermissions: { chief: all, sensor: [read] }\n',
  },
]).model!;

let db: Db;
let a: FastifyInstance;
let b: FastifyInstance;
const token: Record<string, string> = {};
let machine = '';

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('Plant');
  for (const role of ['chief', 'guest', 'sensor']) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    const kind =
      role === 'sensor' ? { kind: 'api_key' as const, agent: true } : { kind: 'session' as const };
    token[role === 'sensor' ? 'agent' : role] = (await pf.issueToken(t.id, u.id, kind)).token;
  }
  const keys = createIntegrations(db);
  token['sensor'] = (await keys.add(t.id, 'plc', { roles: ['sensor'] })).token;
  token['slow'] = (await keys.add(t.id, 'slow', { roles: ['sensor'], rate: 1 })).token;
  a = await createServer({ db, model });
  b = await createServer({ db, model });
  machine = (await call(a, 'chief', 'POST', '/machine', { name: 'Press' })).body.data.id;
}, 60_000);
afterAll(async () => {
  await a.close();
  await b.close();
  await db.close();
});

const call = async (
  app: FastifyInstance,
  who: string,
  method: 'GET' | 'POST',
  url: string,
  payload?: object,
) => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who] ?? 'none'}` },
    ...(payload ? { payload } : {}),
  });
  return { status: r.statusCode, body: r.json() };
};
const send = (who: string, ...values: unknown[]) => call(a, who, 'POST', '/_signals', { values });

describe('signals over the API (D-322)', () => {
  it('a value sent to one server is told by the other, with its age', async () => {
    const r = await send(
      'sensor',
      { signal: 'temperature', key: machine, value: 21.5 },
      { signal: 'queue', key: 'a,b', value: 4 },
      { signal: 'queue', key: 'c', value: 'four' },
    );
    expect(r).toEqual({
      status: 200,
      body: {
        data: { taken: 2, older: 0 },
        errors: [
          { target: 'values[2].value', code: 'DA023', message: 'queue must be a whole number' },
        ],
      },
    });
    let got = await call(b, 'chief', 'GET', '/_signals');
    for (let i = 0; i < 100 && got.body.data.length < 2; i++) {
      await new Promise((done) => setTimeout(done, 20));
      got = await call(b, 'chief', 'GET', '/_signals');
    }
    expect(got.body.data[0]).toEqual({
      signal: 'temperature',
      key: machine,
      value: 21.5,
      at: expect.stringMatching(/Z$/),
      age: expect.any(Number),
      stale: false,
    });
    const keys = async (q: string) =>
      (await call(a, 'chief', 'GET', `/_signals?${q}`)).body.data.map(
        (x: { key: string }) => x.key,
      );
    expect(await keys('signal=queue')).toEqual(['a,b']);
    expect(await keys(`key=${machine}&key=${encodeURIComponent('a,b')}`)).toEqual([machine, 'a,b']);
    expect(await keys('signal=nothing')).toEqual([]);
  });

  it('nothing for those without the right', async () => {
    expect((await call(a, 'guest', 'GET', '/_signals')).body).toEqual({ data: [] });
    // Not even what it sends.
    expect((await call(a, 'sensor', 'GET', '/_signals')).body).toEqual({ data: [] });
    expect((await call(a, 'nobody', 'GET', '/_signals')).status).toBe(401);
    const no = await send('chief', { signal: 'queue', key: 'x', value: 1 });
    expect(no.status).toBe(422);
    expect(no.body.errors[0].message).toBe("no signal 'queue' you may write");
    expect((await send('agent', { signal: 'queue', key: 'x', value: 1 })).body.errors[0].code).toBe(
      'AU012',
    );
  });

  it('keeps the limits', async () => {
    const one = { signal: 'queue', key: 'x', value: 1 };
    expect((await send('slow', one)).status).toBe(200);
    expect((await send('slow', one)).body.errors[0].code).toBe('AU007');
    const many = await send('sensor', ...Array.from({ length: 1001 }, () => one));
    expect(many.status).toBe(400);
    expect(many.body.errors[0].message).toBe('1001 values at once; at most 1000');
    expect(
      (await call(a, 'sensor', 'POST', '/_signals', { value: 1 })).body.errors[0],
    ).toMatchObject({ target: 'values', code: 'AP001' });
    expect(await send('sensor')).toMatchObject({ status: 200, body: { data: { taken: 0 } } });
  });

  it('is in the API description of an app with signals', async () => {
    const doc = (await call(a, 'sensor', 'GET', '/openapi.json')).body;
    expect(Object.keys(doc.paths)).toContain('/_signals');
  });
});
