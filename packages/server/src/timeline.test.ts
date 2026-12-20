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

describe('timeline API (faz-15/03a)', () => {
  it('lists a record and an object timeline with paging', async () => {
    await call('bob', 'POST', `/supplier/${supplier}/_comments`, { body: 'First' });
    const one = await call('ada', 'GET', `/supplier/${supplier}/_timeline`);
    expect(one.statusCode).toBe(200);
    expect(one.json().data.map((e: { kind: string }) => e.kind)).toEqual(['comment', 'create']);
    const p1 = await call('bob', 'GET', '/supplier/_timeline?limit=1');
    expect(p1.json().data).toHaveLength(1);
    const p2 = await call('bob', 'GET', `/supplier/_timeline?limit=1&before=${p1.json().next}`);
    expect(p2.json()).toMatchObject({ data: [{ kind: 'create' }], next: null });
    const bad = await call('bob', 'GET', '/supplier/_timeline?before=zzz');
    expect([bad.statusCode, bad.json().errors[0].code]).toEqual([422, 'PL023']);
    const missing = await call(
      'bob',
      'GET',
      '/supplier/0190d1f6-0000-7000-8000-000000000000/_timeline',
    );
    expect(missing.statusCode).toBe(404);
  });
});
