// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

let db: Db;
let model: SpecModel;
let app: FastifyInstance;
const token: Record<string, string> = {};
let supplier = '';

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  for (const [who, role] of [
    ['bob', 'buyer'],
    ['ada', 'approver'],
  ] as const) {
    const u = await pf.createUser({ email: `${who}@x.test`, password: `pw-${who}-123` });
    await pf.addMember(t.id, u.id, [role]);
    token[who] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
    if (who === 'bob')
      supplier = (
        await createRecordService(db, model).insert(
          { tenantId: t.id, userId: u.id, roles: [role] },
          'supplier',
          { supplier_name: 'Acme' },
        )
      ).id as string;
  }
  app = await createServer({ db, model });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = (
  who: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  body?: object,
) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who]}` },
    ...(body ? { payload: body } : {}),
  });

describe('assignments API (faz-15/02a)', () => {
  it('assigns, filters, completes and removes', async () => {
    const base = `/supplier/${supplier}/_assignments`;
    const add = await call('bob', 'POST', base, { user: 'ada@x.test', due_date: '2027-01-04' });
    expect(add.statusCode).toBe(201);
    const a = add.json().data as { id: string };
    expect(add.json().data).toMatchObject({
      user: { email: 'ada@x.test' },
      due_date: '2027-01-04',
    });
    const dup = await call('bob', 'POST', base, { user: 'ada@x.test' });
    expect([dup.statusCode, dup.json().errors[0].code]).toEqual([409, 'PL021']);

    const mine = await call('ada', 'GET', '/supplier?_assigned=me');
    expect(mine.json().data.map((r: { supplier_name: string }) => r.supplier_name)).toEqual([
      'Acme',
    ]);
    const bad = await call('ada', 'GET', '/supplier?_assigned=all');
    expect([bad.statusCode, bad.json().errors[0].code]).toEqual([422, 'QL004']);

    const denied = await call('ada', 'PATCH', `${base}/${a.id}`, { due_date: '2027-02-01' });
    expect([denied.statusCode, denied.json().errors[0].code]).toEqual([403, 'PL022']);
    const done = await call('ada', 'PATCH', `${base}/${a.id}`, { done: true });
    expect(done.json().data.done_at).not.toBeNull();
    expect((await call('ada', 'GET', base)).json().data).toMatchObject([{ id: a.id, mine: true }]);

    expect((await call('bob', 'DELETE', `${base}/${a.id}`)).statusCode).toBe(204);
    const gone = await call('bob', 'DELETE', `${base}/${a.id}`);
    expect([gone.statusCode, gone.json().errors[0].code]).toEqual([404, 'PL020']);
    const stranger = await call('bob', 'POST', base, { user: 'who@x.test' });
    expect([stranger.statusCode, stranger.json().errors[0].code]).toEqual([422, 'PL019']);
  });
});
