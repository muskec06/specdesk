// SPDX-License-Identifier: AGPL-3.0-or-later
/** Silencing the alerts of a record's live values over HTTP (D-345). */
import {
  applyMigration,
  createNotifier,
  createPlatform,
  createRecordService,
  sql,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './app.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: pl\nroles: [chief, clerk]\nsignals: { heat: { type: int, of: machine, write: [chief], alerts: [{ when: ">80", to: chief }] }, queue: { type: int, read: [clerk, chief], write: [chief], alerts: [{ when: ">8", to: chief }] }, hidden: { type: int, read: [clerk], write: [chief] } }\n',
  },
  {
    path: 'objects/machine.yaml',
    text: 'object: machine\nfields: { name: text }\npermissions: { chief: all, clerk: [read] }\n',
  },
]).model!;

let db: Db;
let app: FastifyInstance;
let id = '';
let tenant = '';
const token: Record<string, string> = {};
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const [t, other] = [await pf.createTenant('T'), await pf.createTenant('O')];
  tenant = t.id;
  for (const [who, role, at] of [
    ['ann', 'chief', t],
    ['dee', 'clerk', t],
    ['eve', 'chief', other],
  ] as const) {
    const u = await pf.createUser({ email: `${who}@x.test` });
    await pf.addMember(at.id, u.id, [role]);
    token[who] = (await pf.issueToken(at.id, u.id, { kind: 'session' })).token;
    if (who === 'ann') token['key'] = (await pf.issueToken(at.id, u.id, { kind: 'api_key' })).token;
    if (who === 'ann')
      token['narrow'] = (
        await pf.issueToken(at.id, u.id, { kind: 'api_key', objects: { read: ['machine'] } })
      ).token;
  }
  id = (await createRecordService(db, model).insert({ tenantId: t.id }, 'machine', { name: 'A' }))
    .id;
  app = await createServer({ db, model });
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (who: string, method: 'GET' | 'PUT' | 'DELETE', body?: object, of = id) => {
  const r = await app.inject({
    method,
    url: `/api/v1/machine/${of}/_silence`,
    headers: { authorization: `Bearer ${token[who]}` },
    ...(body ? { payload: body } : {}),
  });
  const json = r.json<{ data?: unknown; errors?: { code: string }[] }>();
  return [r.statusCode, json.errors?.[0]?.code ?? json.data];
};

it('is done by who is told, and seen by who reads the record', async () => {
  const off = { muted_until: null, muted_by: null };
  expect(await call('ann', 'GET')).toEqual([200, { ...off, told: true }]);
  expect(await call('dee', 'GET')).toEqual([200, { ...off, told: false }]);
  expect(await call('ann', 'PUT', { hours: 4 })).toMatchObject([200, { told: true }]);
  expect(await call('dee', 'GET')).toMatchObject([
    200,
    { muted_by: { email: 'ann@x.test' }, told: false },
  ]);
  expect(await call('dee', 'DELETE')).toEqual([404, 'PL052']);
  expect((await call('ann', 'PUT', { hours: 0 }))[0]).toBe(422);
  expect((await call('ann', 'PUT', {}))[1]).toBe('PL051');
  expect((await call('key', 'PUT', { hours: 4 }))[0]).toBe(403);
  // Another organisation learns nothing.
  expect(await call('eve', 'GET')).toEqual([404, 'DA003']);
  expect(await call('eve', 'PUT', { hours: 4 })).toEqual([404, 'DA003']);
  expect(await call('ann', 'GET', undefined, 'nope')).toEqual([404, 'DA003']);
  expect(await call('ann', 'DELETE')).toEqual([200, { ...off, told: true }]);
});

it('is done for a key without a record too (D-357)', async () => {
  const ask = async (who: string, body?: object, signal = 'queue') => {
    const r = await app.inject({
      method: body ? 'PUT' : 'GET',
      url: `/api/v1/_silences${body ? `/${signal}` : ''}`,
      headers: token[who] ? { authorization: `Bearer ${token[who]}` } : {},
      ...(body ? { payload: body } : {}),
    });
    const json = r.json<{ data?: unknown; errors?: { code: string }[] }>();
    return [r.statusCode, json.errors?.[0]?.code ?? json.data];
  };
  const body = { keys: ['desk'], hours: 4 };
  expect((await ask('nobody'))[0]).toBe(401);
  expect((await ask('nobody', body))[0]).toBe(401);
  expect((await ask('key', body))[0]).toBe(403);
  expect(await ask('dee', body)).toEqual([404, 'PL052']);
  expect(await ask('ann', body, 'heat')).toEqual([404, 'PL052']);
  expect(await ask('ann', { keys: ['desk'] })).toEqual([422, 'PL051']);
  expect(await ask('ann', { hours: 4 })).toEqual([422, 'PL051']);
  const silenced = [{ key: 'desk', muted_by: { email: 'ann@x.test' } }];
  expect(await ask('ann', body)).toMatchObject([200, { told: true, silenced }]);
  const heat = { signal: 'heat', told: false, silenced: [] };
  expect(await ask('dee')).toMatchObject([200, [{ signal: 'queue', told: false, silenced }, heat]]);
  // Another organisation has a queue of its own.
  expect(await ask('eve')).toEqual([200, [{ signal: 'queue', told: true, silenced: [] }, heat]]);
  expect(await ask('eve', { ...body, hours: null })).toMatchObject([200, { silenced: [] }]);
  expect(await ask('dee')).toMatchObject([200, [{ silenced }, heat]]);
  expect(await ask('ann', { ...body, hours: null })).toMatchObject([200, { silenced: [] }]);
  // Nor does a key made for something else, as with `GET /_signals`.
  expect(await ask('narrow')).toEqual([200, [heat]]);

  // Of a record it is told too, to who reads the record (D-364).
  expect((await call('ann', 'PUT', { hours: 4 }))[0]).toBe(200);
  const mine = { ...heat, silenced: [{ key: id, muted_by: { email: 'ann@x.test' } }] };
  for (const who of ['ann', 'dee', 'key', 'narrow']) {
    const [, list] = (await ask(who)) as [number, { signal: string }[]];
    expect(list.filter((x) => x.signal === 'heat')).toMatchObject([mine]);
  }
  expect(await ask('eve')).toMatchObject([200, [{}, heat]]);
  await call('ann', 'DELETE');
  expect(await ask('dee')).toMatchObject([200, [{}, heat]]);
});

it('tells of a silence the caller may see however many others there are', async () => {
  const ask = async () => {
    const r = await app.inject({
      url: '/api/v1/_silences',
      headers: { authorization: `Bearer ${token['dee']}` },
    });
    const list = r.json<{ data: { signal: string; silenced: { key: string }[] }[] }>().data;
    return list.find((x) => x.signal === 'heat')!.silenced.map((x) => x.key);
  };
  await call('ann', 'PUT', { hours: 1 });
  // Records nobody sees, silenced for longer: they come first in the list.
  await db.query(sql`INSERT INTO sd_core.signal_silence (tenant_id, app, object, record_id, muted_until)
    SELECT ${tenant}, 'pl', 'machine', gen_random_uuid(), now() + interval '1 day'
    FROM generate_series(1, 5001)`);
  expect(await ask()).toEqual([id]);
  await db.query(sql`DELETE FROM sd_core.signal_silence`);
});

it('its notice can be read by who may read the value', async () => {
  const [ann] = await db.query<{ id: string }>(
    sql`SELECT id FROM sd_core.users WHERE email = 'ann@x.test'`,
  );
  const say = (object: string) =>
    createNotifier().notify(db, {
      tenantId: tenant,
      userIds: [ann!.id],
      app: 'pl',
      object,
      title: `Limit of ${object}`,
    });
  await say('queue');
  await say('hidden');
  const r = await app.inject({
    method: 'GET',
    url: '/api/v1/_notifications',
    headers: { authorization: `Bearer ${token['ann']}` },
  });
  const seen = r.json<{ data: { object: string; title: string }[] }>().data;
  expect(Object.fromEntries(seen.map((n) => [n.object, n.title]))).toEqual({
    queue: 'Limit of queue',
    hidden: '',
  });
});
