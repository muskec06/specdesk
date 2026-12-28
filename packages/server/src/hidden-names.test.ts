// SPDX-License-Identifier: AGPL-3.0-or-later
/** What stands behind a rule or a sum is not said to who may not read it (faz-31/09). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer } from './index.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: hn\nroles: [boss, clerk]\ncurrency: TRY\ncurrencies: [EUR]\nrates: rate\n',
  },
  {
    path: 'objects/rate.yaml',
    text: 'object: rate\nfields:\n  currency: { type: select, options: [EUR], required: true }\n  date: { type: date, required: true }\n  rate: { type: decimal, scale: 6, required: true }\npermissions: { boss: all }\n',
  },
  {
    path: 'objects/deal.yaml',
    text: `object: deal
currency: { field: cur }
unique: [[year, secret]]
fields:
  title: { type: text }
  year: { type: int }
  secret: { type: text, read: [boss] }
  cur: { type: select, options: [TRY, EUR], read: [boss] }
  amount: { type: money }
permissions: { boss: all, clerk: [read, update] }
`,
  },
]).model!;

let db: Db;
let app: Awaited<ReturnType<typeof createServer>>;
const token: Record<string, string> = {};
const ids: string[] = [];
const call = async (as: string, method: 'GET' | 'PATCH', url: string, payload?: object) => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[as]}` },
    ...(payload ? { payload } : {}),
  });
  return { status: r.statusCode, body: r.body, json: r.json() as Record<string, unknown> };
};

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenant = (await pf.createTenant('T')).id;
  for (const role of ['boss', 'clerk']) {
    const u = await pf.createUser({ email: `${role}@example.com` });
    await pf.addMember(tenant, u.id, [role]);
    token[role] = (await pf.issueToken(tenant, u.id, { kind: 'session' })).token;
  }
  const records = createRecordService(db, model);
  for (const year of [2025, 2026])
    ids.push(
      (
        await records.insert({ tenantId: tenant }, 'deal', {
          title: `D${year}`,
          year,
          secret: 'X1',
          cur: 'EUR',
          amount: '10',
        })
      )['id'] as string,
    );
  app = await createServer({ db, model });
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

it('does not name a hidden field that is unique together with others', async () => {
  const change = { year: 2026, version: 1 };
  const clerk = await call('clerk', 'PATCH', `/deal/${ids[0]}`, change);
  expect([clerk.status, clerk.json]).toMatchObject([
    409,
    { errors: [{ target: 'deal', code: 'DA014' }] },
  ]);
  expect(clerk.body).not.toMatch(/secret|year/);
  expect((await call('clerk', 'GET', '/_spec')).body).not.toContain('secret');
  expect((await call('boss', 'PATCH', `/deal/${ids[0]}`, change)).body).toContain('year, secret');
});

it('does not say which currency has no rate to who may not read it', async () => {
  const sums = '/deal?_totals=amount';
  expect((await call('boss', 'GET', sums)).body).toContain('no rate for EUR');
  const clerk = await call('clerk', 'GET', sums);
  expect(clerk.json['totals_problem']).toMatchObject({ target: 'deal', code: 'DA016' });
  expect(clerk.body).not.toMatch(/EUR|deal\.cur/);
});

it('refuses hundreds of measures in one question', async () => {
  const ask = (n: number) => call('boss', 'GET', `/deal/_aggregate?${'sum=year&'.repeat(n)}`);
  expect((await ask(40)).status).toBe(200);
  const many = await ask(1700);
  expect([many.status, many.body]).toEqual([422, expect.stringContaining('at most 40')]);
});
