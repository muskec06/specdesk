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
      token['bot'] = (await pf.issueToken(t.id, u.id, { kind: 'api_key', agent: true })).token;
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

describe('proposals API (faz-15/05a)', () => {
  it('an agent key reads and proposes; it may not write', async () => {
    expect((await call('bot', 'GET', `/supplier/${supplier}`)).statusCode).toBe(200);
    const w = await call('bot', 'POST', '/supplier', { supplier_name: 'X' });
    expect(w.statusCode).toBe(403);
    expect(w.json().errors[0]).toMatchObject({ code: 'AU012' });
    const keys = await call('bot', 'POST', '/_auth/keys', {});
    expect(keys.statusCode).toBe(403);
    const p = await call('bot', 'POST', '/_proposals', {
      object: 'supplier',
      operation: 'update',
      id: supplier,
      version: 1,
      values: { tax_id: 'TX-9' },
      reason: 'on the invoice',
    });
    expect(p.statusCode).toBe(201);
    expect(p.json().data).toMatchObject({ status: 'open', operation: 'update', base_version: 1 });
    const bad = await call('bot', 'POST', '/_proposals', { object: 'supplier', operation: 'x' });
    const unknown = await call('bot', 'POST', '/_proposals', {
      object: 'supplier',
      operation: 'insert',
      values: { name: 'X' },
      reason: 'r',
    });
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json()).toMatchObject({
      errors: [{ target: 'supplier.name', code: 'DA002', hint: expect.stringMatching(/fields: /) }],
    });
    expect(bad.statusCode).toBe(422);
    const list = await call('ada', 'GET', `/_proposals?object=supplier&id=${supplier}`);
    expect(list.json().data).toHaveLength(1);
    expect((await call('ada', 'GET', '/_proposals?status=nope')).statusCode).toBe(400);
  });

  it('approves as a person who may, refuses others and stale ones, rejects with a note', async () => {
    const [p] = (await call('bob', 'GET', '/_proposals')).json().data as { id: string }[];
    expect((await call('bot', 'POST', `/_proposals/${p!.id}/approve`)).statusCode).toBe(403);
    const ada = await call('ada', 'POST', `/_proposals/${p!.id}/approve`);
    expect(ada.statusCode).toBe(403);
    expect(ada.json().errors[0].code).toBe('PE001');
    const ok = await call('bob', 'POST', `/_proposals/${p!.id}/approve`);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data).toMatchObject({
      status: 'approved',
      decided_by: { email: 'bob@x.test' },
    });
    expect((await call('bob', 'GET', `/supplier/${supplier}`)).json().data.tax_id).toBe('TX-9');
    expect((await call('bob', 'POST', `/_proposals/${p!.id}/approve`)).statusCode).toBe(409);

    const stale = (
      await call('bot', 'POST', '/_proposals', {
        object: 'supplier',
        operation: 'update',
        id: supplier,
        version: 1,
        values: { tax_id: 'TX-0' },
        reason: 'older invoice',
      })
    ).json().data as { id: string };
    const s = await call('bob', 'POST', `/_proposals/${stale.id}/approve`);
    expect(s.statusCode).toBe(409);
    expect(s.json().errors[0].code).toBe('PL026');
    const r = await call('bob', 'POST', `/_proposals/${stale.id}/reject`, { note: 'outdated' });
    expect(r.json().data).toMatchObject({ status: 'rejected', note: 'outdated' });
    expect((await call('bob', 'GET', `/_proposals/${stale.id}`)).json().data.status).toBe(
      'rejected',
    );
    expect((await call('bob', 'GET', '/_proposals/nope')).statusCode).toBe(404);
  });

  it('GET /_work: proposals and assignments that wait for the caller (faz-17/03)', async () => {
    await call('bob', 'POST', `/supplier/${supplier}/_assignments`, { user: 'bob@x.test' });
    await call('bot', 'POST', '/_proposals', {
      object: 'supplier',
      operation: 'insert',
      values: { supplier_name: 'Waiting Co' },
      reason: 'r',
    });
    const bob = (await call('bob', 'GET', '/_work')).json().data;
    expect(bob.assignments).toMatchObject([{ object: 'supplier', record_id: supplier }]);
    expect(bob.proposals[0].values).toEqual({ supplier_name: 'Waiting Co' });
    expect((await call('ada', 'GET', '/_work')).json().data).toEqual({
      approvals: [],
      assignments: [],
      proposals: [],
      watches: [],
      more: false,
    });
    expect((await call('nobody', 'GET', '/_work')).statusCode).toBe(401);
  });
});
