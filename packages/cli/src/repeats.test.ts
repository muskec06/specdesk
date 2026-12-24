// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that come back over HTTP (faz-23/03): people set them, keys and agents only read. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  repeatsJob,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: home\nlabel: Home\nroles: [boss, guest]\n' },
  {
    path: 'objects/bill.yaml',
    text: 'object: bill\nlabel: Bill\ntitle_field: name\nrepeat: true\nfields: { name: text, day: { type: date, default: today } }\npermissions: { boss: all, guest: [read] }\n',
  },
  {
    path: 'objects/note.yaml',
    text: 'object: note\nlabel: Note\nfields: { name: text }\npermissions: { boss: all }\n',
  },
]).model!;
const PASSWORD = 'long-enough-password';

let db: Db;
let app: Awaited<ReturnType<typeof createServer>>;
let boss: Ctx;
let bill: string;
let note: string;
const tokens: Record<string, string> = {};

const call = (method: 'GET' | 'PUT' | 'DELETE', url: string, who: string, payload?: object) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[who]!}` },
    ...(payload ? { payload } : {}),
  });

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const tenant = (await pf.createTenant('T')).id;
  app = await createServer({ db, model, logLevel: 'silent' });
  for (const who of ['boss', 'guest']) {
    const u = await pf.createUser({ email: `${who}@x.io`, password: PASSWORD });
    await pf.addMember(tenant, u.id, [who]);
    if (who === 'boss') {
      boss = { tenantId: tenant, userId: u.id, roles: ['boss'] };
      tokens['key'] = (await pf.issueToken(tenant, u.id, { kind: 'api_key' })).token;
    }
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/_auth/login',
      payload: { email: `${who}@x.io`, password: PASSWORD },
    });
    tokens[who] = (r.json() as { data: { token: string } }).data.token;
  }
  const records = createRecordService(db, model);
  bill = (await records.insert(boss, 'bill', { name: 'Rent' })).id;
  note = (await records.insert(boss, 'note', { name: 'N' })).id;
});
afterAll(async () => {
  await app.close();
  await db.close();
});

it('is set by a person, read by whoever may read the record', async () => {
  const input = { every: 'month', next_on: '2999-01-31' };
  const url = `/bill/${bill}/_repeat`;
  expect((await call('GET', url, 'guest')).json()).toEqual({ data: null });
  expect((await call('PUT', url, 'key', input)).json()).toMatchObject({
    errors: [{ code: 'AU014' }],
  });
  expect((await call('PUT', url, 'guest', input)).statusCode).toBe(403);
  expect((await call('PUT', url, 'boss', { ...input, next_on: '2020-01-01' })).statusCode).toBe(
    422,
  );
  expect((await call('PUT', url, 'boss', { every: 'month' })).statusCode).toBe(400);
  expect((await call('PUT', `/note/${note}/_repeat`, 'boss', input)).json()).toMatchObject({
    errors: [{ code: 'PL037' }],
  });
  const set = await call('PUT', url, 'boss', input);
  expect(set.statusCode).toBe(200);
  expect(set.json()).toMatchObject({ data: { step: 1, ends_on: null, skip: [], title: 'Rent' } });
  for (const who of ['guest', 'key'])
    expect((await call('GET', '/bill/_repeats', who)).json()).toMatchObject({
      data: [{ record_id: bill, next_on: '2999-01-31', by: { id: boss.userId } }],
    });
  expect((await call('DELETE', url, 'guest')).statusCode).toBe(403);
  expect((await call('DELETE', url, 'key')).statusCode).toBe(403);
  expect((await call('DELETE', url, 'boss')).statusCode).toBe(204);
  expect((await call('GET', '/bill/_repeats', 'boss')).json()).toEqual({ data: [] });
});

it('runs as a job every night with the model of that moment', async () => {
  await call('PUT', `/bill/${bill}/_repeat`, 'boss', { every: 'year', next_on: '2999-02-28' });
  let served = { ...model, objects: model.objects.map((o) => ({ ...o })) };
  delete served.objects.find((o) => o.name === 'bill')!.repeat;
  const job = repeatsJob(db, () => served);
  expect(job.cron).toBe('5 0 * * *');
  const night = new Date('2999-02-28T00:05:00Z');
  await job.run(night);
  const count = async () =>
    (await db.query<{ n: number }>(sql`SELECT count(*)::int AS n FROM app_home.bill`))[0]!.n;
  expect(await count()).toBe(1);
  served = model;
  await job.run(night);
  await job.run(night);
  expect(await count()).toBe(2);
});
