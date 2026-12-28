// SPDX-License-Identifier: AGPL-3.0-or-later
import { auditMisfits } from '@specdesk/core';
import {
  applyMigration,
  createJobRunner,
  createPgDb,
  createPlatform,
  createRecordService,
  ensurePlatformSchema,
  ident,
  memoryStore,
  purgeJob,
  sql,
  testDb,
  toPhysical,
  type Db,
  type Hooks,
} from '@specdesk/core';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

// The nightly runs this on PostgreSQL too.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

const model: SpecModel = (() => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: shop\nroles: [clerk, boss, viewer]\nkeep_deleted: 30\n' },
    {
      path: 'objects/firm.yaml',
      text: `object: firm
naming: "{name}"
fields:
  name: { type: text, required: true }
permissions:
  boss: all
  clerk: [read]
`,
    },
    {
      path: 'objects/order.yaml',
      text: `object: order
fields:
  code: { type: text, unique: true }
  secret: { type: text, unique: true, read: [boss] }
  firm: { type: link, to: firm }
  state: { type: select, options: [open, closed], default: open }
  papers: { type: attachment, multiple: true }
  lines: { type: table, fields: { maker: { type: link, to: firm }, qty: { type: int } } }
permissions:
  boss: all
  clerk: { ops: [read, create, delete], where: state=open }
  viewer: [read]
`,
    },
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
})();

let db: Db;
let done: () => Promise<void>;
let app: FastifyInstance;
const store = memoryStore();
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
const restored: string[] = [];
const hooks: Hooks = new Map([
  [
    'order',
    {
      after_restore: [
        {
          name: 'seen',
          fn: (ctx, doc) => {
            if (doc['code'] === 'stop') ctx.fail('code', 'OR001', 'not this one');
            restored.push(`${ctx.event} ${String(doc['code'])}`);
          },
        },
      ],
    },
  ],
]);

/* eslint-disable @typescript-eslint/no-explicit-any */
async function call(as: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(payload ? { payload } : {}),
  });
  const body: any = r.body ? r.json() : {};
  const errors: string[] = (body.errors ?? []).map(
    (e: any) => `${r.statusCode} ${e.target} ${e.code} ${e.message}`,
  );
  return { status: r.statusCode, body, errors };
}
/* eslint-enable */
async function add(object: string, values: object, as = 'boss'): Promise<string> {
  const r = await call(as, 'POST', `/${object}`, values);
  expect(r.errors).toEqual([]);
  return r.body.data.id;
}
const remove = async (object: string, id: string, as = 'boss') =>
  expect((await call(as, 'DELETE', `/${object}/${id}`)).status).toBe(204);
const restore = (object: string, id: string, as = 'boss') =>
  call(as, 'POST', `/${object}/${id}/_restore`);
const attach = (id: string, name: string) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/order/${id}/files/papers?name=${name}`,
    headers: { authorization: `Bearer ${tokens['boss']}`, 'content-type': 'text/plain' },
    payload: name,
  });

beforeAll(async () => {
  if (PG_URL) {
    const name = `specdesk_trash_${Date.now()}`;
    const root = createPgDb(PG_URL);
    await root.exec(`CREATE DATABASE ${name}`);
    db = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
    done = async () => {
      await db.close();
      await root.exec(`DROP DATABASE ${name}`);
      await root.close();
    };
  } else {
    db = await testDb();
    done = () => db.close();
  }
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const ours = (await pf.createTenant('Ours')).id;
  const other = (await pf.createTenant('Other')).id;
  for (const [who, tenant, role] of [
    ['boss', ours, 'boss'],
    ['clerk', ours, 'clerk'],
    ['viewer', ours, 'viewer'],
    ['stranger', other, 'boss'],
  ] as const) {
    const u = await pf.createUser({ email: `${who}@x.test` });
    ids[who] = u.id;
    await pf.addMember(tenant, u.id, [role]);
    tokens[who] = (await pf.issueToken(tenant, u.id, { kind: 'api_key' })).token;
  }
  ids['tenant'] = ours;
  app = await createServer({ db, model, files: store, hooks });
});
afterAll(async () => {
  await app.close();
  await done();
});

describe('restoring what was deleted (faz-21/02a)', () => {
  it('brings a record back with its rows, files and history', async () => {
    const id = await add('order', { code: 'A-1', lines: [{ qty: 2 }, { qty: 3 }] });
    expect((await attach(id, 'a.txt')).statusCode).toBe(201);
    await remove('order', id, 'clerk');
    expect((await call('boss', 'GET', `/order/${id}`)).status).toBe(404);
    const list = (await call('boss', 'GET', '/order/_deleted?q=')).body;
    expect(list.total).toBe(1);
    expect(list.data[0]).toMatchObject({ id, code: 'A-1', deleted_by: ids['clerk'] });
    expect(Date.parse(list.data[0].deleted_at)).toBeGreaterThan(Date.now() - 60_000);

    const back = await restore('order', id);
    expect(back.status).toBe(200);
    expect(back.body.data.lines.map((l: { qty: number }) => l.qty)).toEqual([2, 3]);
    expect(back.body.data).not.toHaveProperty('deleted_at');
    const file = back.body.data.papers[0].id;
    expect(
      (
        await app.inject({
          url: `/api/v1/order/${id}/files/papers/${file}`,
          headers: { authorization: `Bearer ${tokens['boss']}` },
        })
      ).body,
    ).toBe('a.txt');
    expect(restored).toEqual(['after_restore A-1']);
    const history = (await call('boss', 'GET', `/order/${id}/history`)).body.data;
    expect(history.slice(0, 2).map((e: { action: string }) => e.action)).toEqual([
      'restore',
      'delete',
    ]);
    const events = (await call('boss', 'GET', `/order/${id}/_timeline`)).body.data;
    expect(events[0]).toMatchObject({ kind: 'restore', user: { id: ids['boss'] } });
    expect((await call('boss', 'GET', '/order/_deleted')).body.total).toBe(0);
    // A record that is there cannot be restored.
    expect((await restore('order', id)).errors).toEqual([
      `404 order DA003 no deleted record ${id}`,
    ]);
  });

  it('is for who may delete the record, in their rows and tenant', async () => {
    const open = await add('order', { code: 'B-1' });
    const closed = await add('order', { code: 'B-2', state: 'closed' });
    await remove('order', open);
    await remove('order', closed);
    const codes = async (as: string, q = '') =>
      (await call(as, 'GET', `/order/_deleted${q}`)).body.data.map((d: { code: string }) => d.code);
    expect(await codes('boss')).toEqual(['B-2', 'B-1']);
    expect(await codes('boss', '?state=open')).toEqual(['B-1']);
    expect(await codes('clerk')).toEqual(['B-1']);
    expect(await codes('stranger')).toEqual([]);
    for (const url of ['/order/_deleted'])
      expect((await call('viewer', 'GET', url)).errors[0]).toMatch(/^403 order PE001/);
    expect((await restore('order', open, 'viewer')).errors[0]).toMatch(/^403 order PE001/);
    expect((await restore('order', closed, 'clerk')).status).toBe(404);
    expect((await restore('order', closed, 'stranger')).status).toBe(404);
    expect((await restore('order', open, 'clerk')).status).toBe(200);
    expect((await restore('order', closed)).status).toBe(200);
  });

  it('names every clash and changes nothing', async () => {
    const acme = await add('firm', { name: 'Acme' });
    const bolt = await add('firm', { name: 'Bolt' });
    const id = await add('order', {
      code: 'C-1',
      secret: 's1',
      firm: acme,
      lines: [{ maker: bolt }],
    });
    await remove('order', id);
    await remove('firm', acme);
    await remove('firm', bolt);
    const taker = await add('order', { code: 'C-1', secret: 's1', state: 'closed' });
    const name = (await call('boss', 'GET', `/order/${taker}`)).body.data.record_name;
    expect((await restore('order', id)).errors).toEqual([
      `422 order.code DV023 'C-1' is now used by ${name}`,
      `422 order.secret DV023 's1' is now used by ${name}`,
      '422 order.firm DV024 firm Acme was deleted too',
      '422 order.lines.maker DV024 firm Bolt was deleted too',
    ]);
    // The clerk sees neither the closed order nor the secret.
    expect((await restore('order', id, 'clerk')).errors.slice(0, 2)).toEqual([
      "422 order.code DV023 'C-1' is now used by another record",
      '422 order DV023 a value is now used by another record',
    ]);
    // A name taken since.
    const again = await add('firm', { name: 'Acme' });
    expect((await restore('firm', acme)).errors).toEqual([
      "422 firm.record_name DV023 'Acme' is now used by Acme",
    ]);
    await remove('firm', again);
    await remove('order', taker);
    expect((await restore('firm', acme)).status).toBe(200);
    expect((await restore('firm', bolt)).status).toBe(200);
    expect((await restore('order', id)).status).toBe(200);
    // What it linked to was gone before: the record comes back as it was.
    await remove('firm', acme);
    await remove('order', id);
    expect((await restore('order', id)).body.data.firm).toBe(acme);
  });

  it('a hook can refuse; then the record stays deleted', async () => {
    const id = await add('order', { code: 'stop' });
    await remove('order', id);
    expect((await restore('order', id)).errors[0]).toContain('OR001 not this one');
    expect((await call('boss', 'GET', '/order/_deleted?code=stop')).body.total).toBe(1);
  });

  it('removes what was deleted long ago, with files and traces, once nothing links to it', async () => {
    const firm = await add('firm', { name: 'Old' });
    const free = await add('firm', { name: 'Free' });
    const kept = await add('firm', { name: 'Kept' });
    const order = await add('order', { code: 'P-1', firm, lines: [{ maker: free }] });
    const live = await add('order', { code: 'P-2', firm: kept });
    await attach(order, 'p1.txt');
    await attach(live, 'p2.txt');
    await call('boss', 'POST', `/order/${order}/_comments`, { body: 'private words' });
    const files = store.keys().length;
    for (const [o, id] of [
      ['firm', firm],
      ['firm', free],
      ['firm', kept],
      ['order', order],
    ] as const)
      await remove(o, id);

    let now = new Date();
    const runner = createJobRunner({
      db,
      model,
      jobs: new Map(),
      system: [purgeJob(db, model, { files: store })!],
      clock: () => now,
    });
    const at = (days: number) => (now = new Date(Date.now() + days * 86_400_000));
    await runner.tick(); // plans the first run
    at(29);
    expect(await runner.tick()).toMatchObject([{ job: 'sd:purge-deleted', status: 'ok' }]);
    const gone = async (t: string) =>
      (
        await db.query<{ id: string }>(
          sql`SELECT id FROM ${ident('app_shop', t)} WHERE deleted_at IS NOT NULL`,
        )
      ).map((r) => r.id);
    expect(await gone('order')).toContain(order);
    at(32);
    expect(await runner.tick()).toMatchObject([{ status: 'ok' }]);
    expect(await gone('order')).toEqual([]);
    // A live order still links to it (and one restored above to Acme).
    expect(await gone('firm')).toContain(kept);
    expect(await gone('firm')).not.toContain(firm);
    expect(await gone('firm')).not.toContain(free);
    expect(store.keys().length).toBe(files - 1);
    const left = await db.query(sql`SELECT action, changes FROM sd_core.audit
      WHERE record_id = ${order} ORDER BY at, id`);
    expect(left.map((r) => [r['action'], r['changes']])).toEqual([
      ['insert', {}],
      ['update', {}],
      ['delete', {}],
    ]);
    expect(await db.query(sql`SELECT id FROM sd_core.comments WHERE record_id = ${order}`)).toEqual(
      [],
    );
    expect((await restore('order', order)).status).toBe(404);
    expect((await call('boss', 'GET', `/order/${live}`)).status).toBe(200);
  });

  it('emptying what the history said of them is no tampering (faz-32/08)', async () => {
    expect(await auditMisfits(db)).toEqual([]);
  });

  it('keeps everything without the setting; an older audit table takes restores', async () => {
    const app = { ...model.app };
    delete app.keep_deleted;
    expect(purgeJob(db, { ...model, app })).toBeUndefined();
    await db.exec(`DELETE FROM sd_core.audit WHERE action = 'restore';
      ALTER TABLE sd_core.audit DROP CONSTRAINT audit_action_check;
      ALTER TABLE sd_core.audit ADD CONSTRAINT audit_action_check
        CHECK (action IN ('insert', 'update', 'delete', 'transition'))`);
    await ensurePlatformSchema(db);
    const records = createRecordService(db, model);
    const ctx = { tenantId: ids['tenant']! };
    const { id } = await records.insert(ctx, 'firm', { name: 'Again' });
    await records.remove(ctx, 'firm', id);
    await records.restore(ctx, 'firm', id);
    expect((await records.history(ctx, 'firm', id))[0]!.action).toBe('restore');
  });
});
