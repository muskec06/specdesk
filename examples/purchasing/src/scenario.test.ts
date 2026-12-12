// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  applyMigration,
  createPlatform,
  createRecordService,
  ident,
  sql,
  testDb,
  toPhysical,
  uuidv7,
  type Ctx,
  type Db,
  type RecordService,
} from '@specdesk/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPurchasing, seed } from './seed.js';

let db: Db;
let svc: RecordService;
let buyer: Ctx;
let approver: Ctx;
let requester: Ctx;
let requester2: Ctx;

beforeAll(async () => {
  const model = await loadPurchasing();
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  svc = createRecordService(db, model);
  // Real platform users: approved_by links to the tenant's users.
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('Example Co');
  const b = await pf.createUser({ email: 'buyer@example.com' });
  const a = await pf.createUser({ email: 'approver@example.com' });
  await pf.addMember(tenant.id, b.id, ['buyer']);
  await pf.addMember(tenant.id, a.id, ['approver']);
  const r = await pf.createUser({ email: 'requester@example.com' });
  const r2 = await pf.createUser({ email: 'requester2@example.com' });
  await pf.addMember(tenant.id, r.id, ['requester']);
  await pf.addMember(tenant.id, r2.id, ['requester']);
  requester = { tenantId: tenant.id, userId: r.id, roles: ['requester'] };
  requester2 = { tenantId: tenant.id, userId: r2.id, roles: ['requester'] };
  buyer = { tenantId: tenant.id, userId: b.id, roles: ['buyer'] };
  approver = { tenantId: tenant.id, userId: a.id, roles: ['approver'] };
});
afterAll(() => db.close());

describe('purchasing end to end', () => {
  it('runs a request through to a received order', async () => {
    const { suppliers, items } = await seed(svc, buyer, {
      suppliers: 2,
      items: 3,
      requests: 0,
      orders: 0,
    });
    const year = new Date().getUTCFullYear();

    // 1. A requester asks for items.
    const pr = await svc.insert(requester, 'purchase_request', {
      subject: 'Bolts for line 2',
      needed_by: '2027-01-15',
      lines: [
        { item: items[0]!.id, qty: 100, estimated_price: '0.25' },
        { item: items[1]!.id, qty: 10 },
      ],
    });
    expect(pr).toMatchObject({ record_name: `PR-${year}-00001`, status: 'draft' });

    // 2. Workflow (Phase 5) will move status; today a platform write does it.
    const submitted = await svc.update(
      requester,
      'purchase_request',
      pr.id,
      { version: 1, status: 'submitted' },
      { system: true },
    );
    const approved = await svc.update(
      approver,
      'purchase_request',
      pr.id,
      { version: submitted.version, status: 'approved' },
      { system: true },
    );
    expect(approved).toMatchObject({ status: 'approved', version: 3, updated_by: approver.userId });

    // 3. The buyer orders from a supplier, copying the request lines.
    const reqLines = approved['lines'] as { item: string; qty: string }[];
    const po = await svc.insert(buyer, 'purchase_order', {
      supplier: suppliers[0]!.id,
      request: pr.id,
      delivery_date: '2027-01-10',
      lines: reqLines.map((l, i) => ({
        item: l.item,
        qty: l.qty,
        price: i === 0 ? '0.24' : '3.10',
      })),
    });
    expect(po.record_name).toBe(`PO-${year}-00001`);
    expect((po['lines'] as { tax_rate: string }[]).map((l) => l.tax_rate)).toEqual([
      '20.00',
      '20.00',
    ]);
    await svc.update(
      buyer,
      'purchase_request',
      pr.id,
      { version: 3, status: 'ordered' },
      { system: true },
    );

    // 4. Approval and receipt.
    const ok = await svc.update(
      approver,
      'purchase_order',
      po.id,
      {
        version: 1,
        status: 'approved',
        approved_by: approver.userId,
        approved_at: '2026-12-12T09:00:00Z',
      },
      { system: true },
    );
    const received = await svc.update(
      buyer,
      'purchase_order',
      po.id,
      { version: ok.version, status: 'received' },
      { system: true },
    );
    expect(received).toMatchObject({
      status: 'received',
      approved_at: '2026-12-12T09:00:00.000Z',
      version: 3,
    });

    // 5. Lists show the state; a cancelled draft disappears after soft delete.
    const open = await svc.list(buyer, 'purchase_request', { filter: { status: 'ordered' } });
    expect(open.rows.map((r) => r.record_name)).toEqual([`PR-${year}-00001`]);
    const draft = await svc.insert(buyer, 'purchase_order', {
      supplier: suppliers[1]!.id,
      lines: [{ item: items[2]!.id, qty: 1, price: 1 }],
    });
    await svc.remove(buyer, 'purchase_order', draft.id, 1);
    const orders = await svc.list(buyer, 'purchase_order');
    expect(orders.rows.map((r) => r.id)).toEqual([po.id]);

    // 6. A linked supplier cannot be hard-deleted underneath an order.
    await expect(
      db.query(
        sql`DELETE FROM ${ident('app_purchasing', 'supplier')} WHERE id = ${suppliers[0]!.id}`,
      ),
    ).rejects.toThrow(/update or delete on table "supplier"/);
  });

  it('shows requesters only their own requests', async () => {
    const [item] = (await svc.list(requester2, 'item', { limit: 1 })).rows;
    const mine = await svc.insert(requester2, 'purchase_request', {
      subject: 'Gloves',
      lines: [{ item: item!.id, qty: 5 }],
    });
    expect((await svc.list(requester2, 'purchase_request')).rows.map((r) => r.id)).toEqual([
      mine.id,
    ]);
    expect(await svc.get(requester, 'purchase_request', mine.id)).toBeUndefined();
    await expect(
      svc.update(requester, 'purchase_request', mine.id, { version: 1, subject: 'x' }),
    ).rejects.toThrow('DA003');
    const all = await svc.list(buyer, 'purchase_request');
    expect(all.rows.map((r) => r.id)).toContain(mine.id);
    expect(all.total).toBeGreaterThan(1);
    await expect(svc.insert(requester, 'purchase_order', {})).rejects.toThrow(
      'purchase_order PE001 role(s) requester cannot create purchase_order',
    );
    await expect(svc.remove(requester2, 'purchase_request', mine.id)).rejects.toThrow('PE001');
  });

  it('seeds deterministic data', async () => {
    const T: Ctx = { tenantId: uuidv7() };
    const a = await seed(svc, T, { seed: 42, suppliers: 3, items: 5, requests: 4, orders: 4 });
    expect(a.orders).toHaveLength(4);
    const U: Ctx = { tenantId: uuidv7() };
    const b = await seed(svc, U, { seed: 42, suppliers: 3, items: 5, requests: 4, orders: 4 });
    const shape = (r: typeof a) => r.items.map((i) => [i['item_name'], i['unit']]);
    expect(shape(b)).toEqual(shape(a));
  });

  it('lists a page of 10k orders quickly (smoke)', async () => {
    const T: Ctx = { tenantId: uuidv7() };
    const { suppliers } = await seed(svc, T, { suppliers: 1, items: 1, requests: 0, orders: 0 });
    // Bulk rows straight in SQL: this measures reading, not 10k validated inserts.
    await db.query(sql`
      INSERT INTO ${ident('app_purchasing', 'purchase_order')} (id, tenant_id, record_name, supplier, order_date, status)
      SELECT gen_random_uuid(), ${T.tenantId}::uuid, 'BULK-' || g, ${suppliers[0]!.id}::uuid,
             DATE '2026-01-01' + (g % 365), (ARRAY['draft','approved','sent','received'])[1 + g % 4]
      FROM generate_series(1, 10000) AS g`);
    await svc.list(T, 'purchase_order', { limit: 1 }); // warm up
    const t0 = performance.now();
    const page = await svc.list(T, 'purchase_order', {
      filter: { status: 'approved' },
      sort: { field: 'order_date', dir: 'desc' },
      limit: 50,
    });
    const ms = performance.now() - t0;
    expect(page.total).toBe(2500);
    expect(page.rows).toHaveLength(50);
    console.info(`[perf] purchase_order list page (10k rows, PGlite): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(1500);
  }, 60_000);
});
