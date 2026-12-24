// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  applyMigration,
  createPgliteDb,
  createPlatform,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { createServer, type StudioBackend } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSandboxes } from './sandbox.js';
import { createStudioBackend } from './studio.js';

const root = mkdtempSync(join(tmpdir(), 'specdesk-sandbox-'));
const dir = join(root, 'app');
const tokens: Record<string, string> = {};
let db: Db;
let backend: StudioBackend;
let app: Awaited<ReturnType<typeof createServer>>;

beforeAll(async () => {
  cpSync(resolve(import.meta.dirname, '../../../examples/purchasing'), dir, {
    recursive: true,
    filter: (src) => !/node_modules|tsconfig\.json$/.test(src),
  });
  const model = (await loadSpecDir(dir)).model!;
  db = await createPgliteDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  for (const role of ['designer', 'buyer']) {
    const u = await pf.createUser({ email: `${role}@acme.test` });
    await pf.addMember(t.id, u.id, [role]);
    tokens[role] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
  }
  backend = createStudioBackend(dir);
  app = await createServer({ db, model, studio: { backend, role: 'designer' } });
}, 60_000);
afterAll(async () => {
  await backend.close!();
  await app.close();
  await db.close();
  rmSync(root, { recursive: true, force: true });
});

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
async function call(method: Method, url: string, body?: unknown, as = 'designer') {
  const r = await app.inject({
    method,
    url: `/api/v1/_studio${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = r.json() as any;
  return {
    status: r.statusCode,
    data: json.data ?? json,
    total: json.total,
    code: json.errors?.[0]?.code,
  };
}
const open = async (path: string, ops: unknown[], as?: string) =>
  (await call('POST', '/sandbox', { path, ops, ...(as ? { as } : {}) })).data as {
    id: string;
    lines?: string[];
  };

describe('the app of an unsaved spec', () => {
  it('serves the unsaved model with sample records and writes no file', async () => {
    const path = 'objects/item.yaml';
    const before = readFileSync(join(dir, path), 'utf8');
    const { id } = await open(path, [
      { at: 'fields.shelf', set: { type: 'text', sample: ['A-1', 'B-2'] } },
    ]);
    const model = await call('GET', `/sandbox/${id}/_spec`);
    expect(model.status).toBe(200);
    const item = model.data.objects.find((o: { name: string }) => o.name === 'item');
    expect(item.fields.map((f: { name: string }) => f.name)).toContain('shelf');
    const rows = await call('GET', `/sandbox/${id}/item?limit=50&sort=shelf`);
    expect(rows.total).toBeGreaterThan(5);
    expect(rows.data[0].shelf).toBe('A-1');
    // A query with coded signs arrives as it was sent.
    const one = await call('GET', `/sandbox/${id}/item?shelf=${encodeURIComponent('B-2')}&limit=1`);
    expect(one.data[0].shelf).toBe('B-2');
    const record = await call('GET', `/sandbox/${id}/item/${rows.data[0].id}`);
    expect(record.data.id).toBe(rows.data[0].id);
    expect(readFileSync(join(dir, path), 'utf8')).toBe(before);
    // The real app has neither the field nor the records.
    const real = await app.inject({
      url: '/api/v1/item',
      headers: { authorization: `Bearer ${tokens['buyer']}` },
    });
    expect(real.json()).toMatchObject({ data: [], total: 0 });
  }, 60_000);

  it('keeps the records when only a view changes', async () => {
    const ids = async (id: string) =>
      (await call('GET', `/sandbox/${id}/item?limit=50`)).data.map((r: { id: string }) => r.id);
    const a = await open('views/item.yaml', []);
    const b = await open('views/item.yaml', [{ at: 'views.form.layout.0.section', set: 'Head' }]);
    expect(b.id).not.toBe(a.id);
    expect(await ids(b.id)).toEqual(await ids(a.id));
    expect(await open('views/item.yaml', [])).toEqual(a);
  }, 60_000);

  it('answers as the role asked for', async () => {
    const one = await open('views/item.yaml', [], 'requester');
    const me = await call('GET', `/sandbox/${one.id}/_auth/me`);
    expect(me.data.roles).toEqual(['requester']);
    expect(me.data.studio).toBeUndefined();
    // Rules of the unsaved spec hold: a field only buyers read is not there for others.
    const ops = [{ at: 'fields.cost', set: { type: 'decimal', read: ['buyer'] } }];
    const costs = async (as?: string) => {
      const { id } = await open('objects/item.yaml', ops, as);
      const rows = (await call('GET', `/sandbox/${id}/item?limit=2`)).data as object[];
      return rows.map((r) => 'cost' in r);
    };
    expect(await costs()).toEqual([true, true]);
    expect(await costs('requester')).toEqual([false, false]);
    const no = await open('views/item.yaml', [], 'nobody');
    expect(no.lines![0]).toMatch(/^unknown role 'nobody'; roles: /);
  }, 60_000);

  it('refuses every write, and everyone without the studio role', async () => {
    const { id } = await open('views/item.yaml', []);
    const total = (await call('GET', `/sandbox/${id}/item`)).total;
    const row = (await call('GET', `/sandbox/${id}/item?limit=1`)).data[0];
    for (const [m, url] of [
      ['POST', '/item'],
      ['PATCH', `/item/${row.id}`],
      ['PUT', `/item/${row.id}`],
      ['DELETE', `/item/${row.id}`],
      ['POST', '/_auth/logout'],
    ] as const)
      expect(await call(m, `/sandbox/${id}${url}`, {})).toMatchObject({
        status: 403,
        code: 'ST005',
      });
    expect((await call('GET', `/sandbox/${id}/item`)).total).toBe(total);
    expect(await call('GET', `/sandbox/${id}/item`, undefined, 'buyer')).toMatchObject({
      status: 403,
      code: 'ST003',
    });
    expect((await call('POST', '/sandbox', { path: 'app.yaml', ops: [] }, 'buyer')).code).toBe(
      'ST003',
    );
    // No stream is opened, and an app nobody started is not there.
    expect((await call('GET', `/sandbox/${id}/_live`)).code).toBe('ST006');
    expect((await call('GET', '/sandbox/none/item')).code).toBe('ST006');
  }, 60_000);

  it('says why a spec with errors has no preview', async () => {
    const r = await open('objects/item.yaml', [{ at: 'fields.weight.type', set: 'nope' }]);
    expect(r.id).toBeUndefined();
    expect(r.lines![0]).toMatch(/^objects\/item\.yaml:\d+/);
    expect((await call('POST', '/sandbox', { path: '../x.yaml', ops: [] })).code).toBe('ST001');
  });
});

describe('what previews hold', () => {
  it('is at most two databases, the ones used last', async () => {
    const base = (await loadSpecDir(dir)).model!;
    const named = (name: string) => ({ ...base, app: { ...base.app, name } });
    const boxes = createSandboxes();
    // Two askers of the same app share it.
    const [a, same] = await Promise.all([boxes.open(base), boxes.open(base)]);
    expect(same).toBe(a);
    const b = await boxes.open(named('b'));
    expect((await boxes.get(a, '/_spec'))!.status).toBe(200);
    // `b` was used longest ago now.
    const c = await boxes.open(named('c'));
    expect(await boxes.get(b, '/_spec')).toBeUndefined();
    expect((await boxes.get(a, '/_spec'))!.status).toBe(200);
    expect((await boxes.get(c, '/_spec'))!.status).toBe(200);
    await boxes.close();
    expect(await boxes.get(a, '/_spec')).toBeUndefined();
  }, 60_000);

  it('is nothing when nobody looks', async () => {
    // Far less than it takes to start: the time counts from the end of the work.
    const boxes = createSandboxes(20);
    const id = await boxes.open((await loadSpecDir(dir)).model!);
    expect(id).toMatch(/^[0-9a-f]{16}-[0-9a-f]{16}$/);
    await new Promise((done) => setTimeout(done, 200));
    expect(await boxes.get(id, '/_spec')).toBeUndefined();
  }, 60_000);
});
