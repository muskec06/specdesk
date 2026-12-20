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

describe('comments API (faz-15/01a)', () => {
  it('adds, lists, edits and deletes a comment', async () => {
    const base = `/supplier/${supplier}/_comments`;
    const add = await call('bob', 'POST', base, { body: 'Ask @ada@x.test' });
    expect(add.statusCode).toBe(201);
    const c = add.json().data as { id: string; mentions: string[] };
    expect(c.mentions).toEqual(['ada@x.test']);

    const list = await call('ada', 'GET', base);
    expect(list.statusCode).toBe(200);
    expect(list.json().data).toMatchObject([{ id: c.id, body: 'Ask @ada@x.test', mine: false }]);
    const unread = await call('ada', 'GET', '/_notifications/count');
    expect(unread.json()).toMatchObject({ data: { unread: 1 } });

    const denied = await call('ada', 'PATCH', `${base}/${c.id}`, { body: 'no' });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().errors[0].code).toBe('PL016');
    const edited = await call('bob', 'PATCH', `${base}/${c.id}`, { body: 'Asked.' });
    expect(edited.json().data).toMatchObject({ body: 'Asked.', mine: true });

    expect((await call('bob', 'DELETE', `${base}/${c.id}`)).statusCode).toBe(204);
    const gone = await call('bob', 'DELETE', `${base}/${c.id}`);
    expect(gone.statusCode).toBe(404);
    expect(gone.json().errors[0].code).toBe('PL015');
  });

  it('answers with codes for bad input', async () => {
    const base = `/supplier/${supplier}/_comments`;
    const empty = await call('bob', 'POST', base, { body: ' ' });
    expect([empty.statusCode, empty.json().errors[0].code]).toEqual([422, 'PL008']);
    const stranger = await call('bob', 'POST', base, { body: '@who@x.test' });
    expect([stranger.statusCode, stranger.json().errors[0].code]).toEqual([422, 'PL017']);
    const nope = await call('bob', 'GET', '/nope/x/_comments');
    expect(nope.json().errors[0].code).toBe('AP003');
    const missing = await call(
      'bob',
      'GET',
      '/supplier/0190d1f6-0000-7000-8000-000000000000/_comments',
    );
    expect([missing.statusCode, missing.json().errors[0].code]).toEqual([404, 'DA003']);
  });
});
