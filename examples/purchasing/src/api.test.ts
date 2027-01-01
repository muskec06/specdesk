// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  applyMigration,
  createPgDb,
  loadHooks,
  createPlatform,
  sql,
  testDb,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import type { SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_DIR, loadPurchasing } from './seed.js';

/** Set to run against a real PostgreSQL (nightly CI); otherwise PGlite in process. */
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

let db: Db;
let app: Awaited<ReturnType<typeof createServer>>;
let model: SpecModel;
let tenantId: string;
const token: Record<string, string> = {};

type Body = { data?: unknown; errors?: { code: string; target: string }[]; total?: number };
type Res = { status: number; body: Body };

async function call(
  who: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: Record<string, unknown>,
): Promise<Res> {
  const r = await app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token[who]}` },
    ...(payload ? { payload } : {}),
  });
  return { status: r.statusCode, body: r.body ? (r.json() as Body) : {} };
}
const data = <T = Record<string, unknown>>(r: Res): T => r.body.data as T;
const code = (r: Res): string => `${r.status} ${r.body.errors?.[0]?.code ?? ''}`;

beforeAll(async () => {
  model = await loadPurchasing();
  if (PG_URL) {
    db = createPgDb(PG_URL);
    await db.exec(
      'DROP SCHEMA IF EXISTS app_purchasing CASCADE; DROP SCHEMA IF EXISTS sd_meta CASCADE; DROP SCHEMA IF EXISTS sd_core CASCADE;',
    );
  } else {
    db = await testDb();
  }
  await applyMigration(db, toPhysical(model));
  // Admin setup (what `specdesk admin` does).
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('Example Co')).id;
  for (const [email, roles] of [
    ['rita@example.com', ['requester']],
    ['ralf@example.com', ['requester']],
    ['bob@example.com', ['buyer']],
    ['ada@example.com', ['approver']],
  ] as const) {
    const u = await pf.createUser({ email, password: `${email}-pw` });
    await pf.addMember(tenantId, u.id, [...roles]);
  }
  app = await createServer({ db, model, hooks: await loadHooks(APP_DIR, model) });
  for (const email of ['rita', 'ralf', 'bob', 'ada']) {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/_auth/login',
      payload: { email: `${email}@example.com`, password: `${email}@example.com-pw` },
    });
    token[email] = (r.json() as { data: { token: string } }).data.token;
  }
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('purchasing over HTTP', () => {
  it('runs request → order with permissions enforced', async () => {
    // Buyer keeps master data.
    const sup = data<{ id: string }>(
      await call('bob', 'POST', '/supplier', { supplier_name: 'Bolt & Co' }),
    );
    const item = data<{ id: string }>(
      await call('bob', 'POST', '/item', { item_code: 'B-10', item_name: 'Bolt M10' }),
    );
    expect(code(await call('rita', 'POST', '/item', { item_code: 'X' }))).toBe('403 PE001');

    // A requester asks; another requester cannot see it, the buyer can.
    const pr = await call('rita', 'POST', '/purchase_request', {
      subject: 'Bolts for line 2',
      lines: [{ item: item.id, qty: 100, estimated_price: '0.25' }],
    });
    expect(pr.status).toBe(201);
    const prId = data<{ id: string }>(pr).id;
    expect(data(pr)).toMatchObject({ status: 'draft', record_name: expect.stringMatching(/^PR-/) });
    expect(code(await call('ralf', 'GET', `/purchase_request/${prId}`))).toBe('404 DA003');
    expect((await call('ralf', 'GET', '/purchase_request')).body.total).toBe(0);
    expect((await call('bob', 'GET', '/purchase_request')).body.total).toBe(1);

    // The buyer orders; requesters may read orders but not create them.
    const po = await call('bob', 'POST', '/purchase_order', {
      supplier: sup.id,
      request: prId,
      lines: [{ item: item.id, qty: 100, price: '0.22' }],
    });
    expect(po.status).toBe(201);
    const order = data<{ id: string; version: number }>(po);
    expect(code(await call('rita', 'POST', '/purchase_order', { supplier: sup.id }))).toBe(
      '403 PE001',
    );
    expect((await call('rita', 'GET', `/purchase_order/${order.id}`)).status).toBe(200);

    // Hooks: before_save refuses a delivery before the order date; after_save
    // remembers the ordered price on the item.
    const late = await call('bob', 'POST', '/purchase_order', {
      supplier: sup.id,
      order_date: '2026-03-10',
      delivery_date: '2026-03-01',
      lines: [{ item: item.id, qty: 1, price: '0.30' }],
    });
    expect(code(late)).toBe('422 PO001');
    expect(late.body.errors?.[0]).toMatchObject({ target: 'purchase_order.delivery_date' });
    expect(data(await call('bob', 'GET', `/item/${item.id}`))).toMatchObject({
      last_price: expect.stringMatching(/^0\.22/),
    });

    // The approver may update orders but not delete them; status moves by workflow
    // (Phase 5), so a direct status change is refused as readonly.
    const note = await call('ada', 'PATCH', `/purchase_order/${order.id}`, {
      version: order.version,
      notes: 'Checked prices',
    });
    expect(data(note)).toMatchObject({ notes: 'Checked prices', version: 2 });
    const status = await call('ada', 'PATCH', `/purchase_order/${order.id}`, {
      version: 2,
      status: 'approved',
    });
    expect(status.status).toBe(422);
    expect(status.body.errors?.[0]).toMatchObject({ target: 'purchase_order.status' });
    expect(status.body.errors?.[0]?.code).toBe('DV014');

    // Status moves by workflow transitions (D-073).
    const offered = await call('ada', 'GET', `/purchase_order/${order.id}/_transitions`);
    expect(data<{ name: string; allowed: boolean }[]>(offered)).toEqual([
      expect.objectContaining({ name: 'submit', allowed: false }),
      expect.objectContaining({ name: 'cancel', allowed: false }),
    ]);
    const tr = (who: string, name: string, version?: number) =>
      call(
        who,
        'POST',
        `/purchase_order/${order.id}/_transition/${name}`,
        version === undefined ? {} : { version },
      );
    expect(code(await tr('bob', 'submit'))).toBe('428 AP002');
    expect(code(await tr('ada', 'submit', 2))).toBe('403 PE001');
    expect(code(await tr('ada', 'approve', 2))).toBe('422 DV015');
    expect(code(await tr('bob', 'submit', 1))).toBe('409 DA004');
    expect(code(await tr('bob', 'bogus', 2))).toBe('404 DA007');
    expect(data(await tr('bob', 'submit', 2))).toMatchObject({
      status: 'pending_approval',
      version: 3,
    });
    expect(data(await tr('ada', 'approve', 3))).toMatchObject({
      status: 'approved',
      approved_by: expect.any(String),
    });
    expect(code(await tr('bob', 'send', 4))).toBe('422 DV017');

    // Notifications (D-076): approvers heard about the submit, the creator about the approval.
    const adaInbox = data<{ id: string; title: string; link: string }[]>(
      await call('ada', 'GET', '/_notifications'),
    );
    expect(adaInbox.map((n) => n.title)).toEqual([expect.stringMatching(/^PO-.* needs approval$/)]);
    expect(adaInbox[0]!.link).toBe(`/purchase_order/${order.id}`);
    expect(data(await call('bob', 'GET', '/_notifications/count'))).toEqual({ unread: 1 });
    expect((await call('ada', 'POST', `/_notifications/${adaInbox[0]!.id}/read`)).status).toBe(204);
    expect(code(await call('bob', 'POST', `/_notifications/${adaInbox[0]!.id}/read`))).toBe(
      '404 DA003',
    );
    expect(data(await call('ada', 'GET', '/_notifications/count'))).toEqual({ unread: 0 });
    expect(data(await call('bob', 'POST', '/_notifications/read-all'))).toEqual({ read: 1 });
    expect(code(await call('ada', 'DELETE', `/purchase_order/${order.id}`))).toBe('403 PE001');

    const h = await call('bob', 'GET', `/purchase_order/${order.id}/history`);
    expect(
      data<{ action: string; transition?: string }[]>(h).map((e) => e.transition ?? e.action),
    ).toEqual(['approve', 'submit', 'update', 'insert']);
  });

  it('keeps hooks and transitions fast (faz-5/09)', async () => {
    const sup = data<{ id: string }>(
      await call('bob', 'POST', '/supplier', { supplier_name: 'Timing Supplies' }),
    );
    const item = data<{ id: string }>(
      await call('bob', 'POST', '/item', { item_code: 'T-1', item_name: 'Timer' }),
    );
    const n = 20;
    const ids: string[] = [];
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      const r = await call('bob', 'POST', '/purchase_order', {
        supplier: sup.id,
        order_date: '2026-03-01',
        delivery_date: '2026-03-10',
        lines: [{ item: item.id, qty: 2, price: `${i + 1}.00` }],
      });
      expect(r.status).toBe(201);
      ids.push(data<{ id: string }>(r).id);
    }
    const saveMs = (performance.now() - t0) / n;
    const t1 = performance.now();
    for (const id of ids) {
      const r = await call('bob', 'POST', `/purchase_order/${id}/_transition/submit`, {
        version: 1,
      });
      expect(r.status).toBe(200);
    }
    const trMs = (performance.now() - t1) / n;
    console.log(
      `[perf] save with 2 hooks ${saveMs.toFixed(1)} ms, transition with notify ${trMs.toFixed(1)} ms (avg of ${n}, ${PG_URL ? 'PostgreSQL' : 'PGlite'})`,
    );
    expect(saveMs).toBeLessThan(500);
    expect(trMs).toBeLessThan(500);
  }, 60_000);

  it('lists 100k orders with filter and sort quickly', async () => {
    const [sup] = await db.query<{ id: string }>(
      sql`SELECT id FROM app_purchasing.supplier WHERE tenant_id = ${tenantId} LIMIT 1`,
    );
    const t0 = performance.now();
    await db.query(sql`INSERT INTO app_purchasing.purchase_order
        (id, tenant_id, record_name, supplier, order_date, status)
      SELECT gen_random_uuid(), ${tenantId}, 'PO-BULK-' || g, ${sup!.id},
        date '2026-01-01' + (g % 365), (ARRAY['draft','approved','sent'])[g % 3 + 1]
      FROM generate_series(1, 100000) g`);
    await db.exec('ANALYZE app_purchasing.purchase_order');
    const seedMs = performance.now() - t0;

    const url =
      '/purchase_order?status=approved&order_date[gte]=2026-06-01&order_date[lte]=2026-12-31&sort=-order_date,record_name&limit=50';
    await call('bob', 'GET', url); // warm-up
    const t1 = performance.now();
    const r = await call('bob', 'GET', url);
    const ms = performance.now() - t1;
    expect(r.status).toBe(200);
    expect(r.body.total).toBeGreaterThan(10_000);
    expect(data<unknown[]>(r)).toHaveLength(50);
    expect(data<{ order_date: string }[]>(r)[0]!.order_date).toBe('2026-12-31');
    console.log(
      `[perf] API list 100k orders (${PG_URL ? 'PostgreSQL' : 'PGlite'}): ${ms.toFixed(1)} ms; seed ${(seedMs / 1000).toFixed(1)} s`,
    );
    expect(ms).toBeLessThan(2000);
  }, 120_000);
});
