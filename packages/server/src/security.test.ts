// SPDX-License-Identifier: AGPL-3.0-or-later
/** Attacks tried in the second security review (faz-21/03b); each one must be refused. */
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createIntegrations,
  createPlatform,
  createRecordService,
  remindOverdue,
  sql,
  testDb,
  toPhysical,
  type Db,
  type LiveEvent,
  type LiveHub,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

let db: Db;
let model: SpecModel;
let app: FastifyInstance;
let tenant = '';
let supplier = '';
const ids: Record<string, string> = {};
const token: Record<string, string> = {};
/** Live events by hand: what each open stream is told. */
const listeners = new Set<(e: LiveEvent) => void>();
const live: LiveHub = {
  available: true,
  subscribe: async (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  close: async () => listeners.clear(),
};

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('Acme')).id;
  for (const [who, roles] of [
    ['bob', ['buyer']],
    ['ada', ['admin', 'approver']],
  ] as const) {
    const u = await pf.createUser({ email: `${who}@x.test`, password: `pw-${who}-123` });
    ids[who] = u.id;
    await pf.addMember(tenant, u.id, [...roles]);
    token[who] = (await pf.issueToken(tenant, u.id, { kind: 'session' })).token;
  }
  supplier = (
    await createRecordService(db, model).insert(
      { tenantId: tenant, userId: ids['bob']!, roles: ['buyer'] },
      'supplier',
      { supplier_name: 'Acme' },
    )
  ).id;
  const keys = createIntegrations(db);
  token['reader'] = (
    await keys.add(tenant, 'reader', { roles: ['buyer'], objects: { read: ['supplier'] }, days: 1 })
  ).token;
  token['writer'] = (
    await keys.add(tenant, 'writer', { roles: ['buyer'], objects: { write: ['supplier'] } })
  ).token;
  token['adminkey'] = (
    await pf.issueToken(tenant, ids['ada']!, { kind: 'api_key', name: 'k' })
  ).token;
  app = await createServer({ db, model, live });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (
  who: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  body?: object,
) => {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who]}` },
    ...(body ? { payload: body } : {}),
  });
  const json = r.body ? (r.json() as { errors?: { code: string }[]; data?: never }) : {};
  return { status: r.statusCode, code: json.errors?.[0]?.code, data: json.data as unknown };
};

describe('an API key does not outgrow itself', () => {
  it('makes no key: a limited one would have none of its limits', async () => {
    const r = await call('reader', 'POST', '/_auth/keys', { name: 'mine' });
    expect([r.status, r.code]).toEqual([403, 'AU014']);
  });

  it('revokes no other key and changes no integration', async () => {
    const own = (await call('ada', 'POST', '/_auth/keys', { name: 'own' })).data as { id: string };
    expect((await call('adminkey', 'DELETE', `/_auth/keys/${own.id}`)).code).toBe('AU014');
    expect((await call('adminkey', 'POST', '/_admin/integrations/writer/rotate')).code).toBe(
      'AU014',
    );
    expect((await call('adminkey', 'DELETE', '/_admin/integrations/writer')).code).toBe('AU014');
    expect((await call('adminkey', 'GET', '/_admin/integrations')).status).toBe(200);
    expect((await call('ada', 'DELETE', `/_auth/keys/${own.id}`)).status).toBe(204);
  });
});

it('the time of a failed sign-in does not tell who has an account', async () => {
  const pf = createPlatform(db);
  const best = { 'bob@x.test': Infinity, 'nobody@x.test': Infinity };
  // In turns: a machine that is busy for a moment is so for both.
  for (let i = 0; i < 8; i++)
    for (const email of ['bob@x.test', 'nobody@x.test'] as const) {
      const t = performance.now();
      await pf.checkPassword(email, 'wrong');
      best[email] = Math.min(best[email], performance.now() - t);
    }
  expect(best['nobody@x.test']).toBeGreaterThan(best['bob@x.test'] / 3);
});

describe('object limits of a key hold beyond the record itself', () => {
  it('a key that reads suppliers comments, assigns and decides nothing there', async () => {
    const at = `/supplier/${supplier}`;
    expect((await call('reader', 'GET', at)).status).toBe(200);
    expect((await call('reader', 'POST', `${at}/_comments`, { body: 'hi' })).code).toBe('PE002');
    expect((await call('reader', 'POST', `${at}/_assignments`, { user: 'ada@x.test' })).code).toBe(
      'PE002',
    );
    const { version } = (await call('bob', 'GET', at)).data as { version: number };
    const p = (
      await call('bob', 'POST', '/_proposals', {
        object: 'supplier',
        operation: 'update',
        id: supplier,
        version,
        values: { supplier_name: 'Acme Ltd' },
        reason: 'new name',
      })
    ).data as { id: string };
    expect((await call('reader', 'POST', `/_proposals/${p.id}/reject`)).code).toBe('PE001');
    expect((await call('reader', 'POST', `/_proposals/${p.id}/approve`)).code).toBe('PE002');
    // One that may write suppliers may.
    expect((await call('writer', 'POST', `${at}/_comments`, { body: 'hi' })).status).toBe(201);
    expect((await call('writer', 'POST', `/_proposals/${p.id}/reject`)).status).toBe(200);
  });

  it('a stream tells a key only of its objects', async () => {
    const addr = await app.listen({ port: 0, host: '127.0.0.1' });
    const stop = new AbortController();
    const seen: Record<string, string> = {};
    const reads = ['reader', 'writer'].map(async (who) => {
      const r = await fetch(`${addr}/api/v1/_live`, {
        headers: { authorization: `Bearer ${token[who]}` },
        signal: stop.signal,
      });
      const body = r.body!.getReader();
      seen[who] = '';
      const text = new TextDecoder();
      void (async () => {
        for (;;) {
          const { value, done } = await body.read();
          if (done) return;
          seen[who] += text.decode(value);
        }
      })().catch(() => undefined);
    });
    await Promise.all(reads);
    const event = (object: string): LiveEvent => ({
      tenant,
      app: model.app.name,
      object,
      id: supplier,
      kind: 'record',
      action: 'update',
      by: null,
      owner: ids['bob']!,
    });
    for (const fn of listeners) for (const o of ['purchase_order', 'supplier']) fn(event(o));
    await expect.poll(() => Object.values(seen).every((s) => s.includes('supplier'))).toBe(true);
    stop.abort();
    expect(seen['reader']).not.toContain('purchase_order');
    expect(seen['writer']).not.toContain('purchase_order');
  });
});

describe('what a person may not see any more', () => {
  it('is not in the reminder of an old assignment', async () => {
    const pf = createPlatform(db);
    const u = await pf.createUser({ email: 'eve@x.test', password: 'pw-eve-123' });
    await pf.addMember(tenant, u.id, ['buyer']);
    const at = `/supplier/${supplier}/_assignments`;
    const due = { user: 'eve@x.test', due_date: '2026-01-02' };
    expect((await call('bob', 'POST', at, due)).status).toBe(201);
    await db.query(sql`UPDATE sd_core.memberships SET roles = '{}' WHERE user_id = ${u.id}`);
    expect(await remindOverdue(db, model, new Date('2026-02-01T06:00:00Z'))).toBe(0);
    const [n] = await db.query<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM sd_core.notifications
        WHERE user_id = ${u.id} AND title LIKE 'Overdue%'`,
    );
    expect(n!.n).toBe(0);
  });
});

it('a parameter given twice is an answer, not a failure', async () => {
  for (const url of [
    '/_search?q=a&q=b',
    '/_search?q=a&limit=1&limit=2',
    '/_views/filters?object=supplier&object=item',
    '/_proposals?object=supplier&object=item',
    '/_proposals?id=a&id=b',
    '/_proposals?status=open&status=all',
    '/_notifications?limit=1&limit=2',
    '/supplier?q=a&q=b',
    '/supplier?limit=1&limit=2',
    '/supplier?sort=x&sort=y',
    '/supplier/_timeline?before=1&before=2',
    '/supplier/_aggregate?measure=count&measure=count&group=x&group=y',
    `/supplier/${supplier}/history?limit=1&limit=2`,
    '/supplier/_deleted?q=a&q=b',
    '/supplier/_export?format=csv&format=json',
  ]) {
    const r = await call('bob', 'GET', url);
    expect([url, r.status >= 500]).toEqual([url, false]);
  }
});
