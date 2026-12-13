// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { DataError } from './errors.js';
import { ValidationError } from './validate.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { isUuid, uuidv7 } from './uuid.js';

const A: Ctx = { tenantId: uuidv7(), userId: uuidv7() };
const B: Ctx = { tenantId: uuidv7() };

let db: Db;
let svc: RecordService;

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)),
  );
  const model: SpecModel = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  svc = createRecordService(db, model);
});
afterAll(() => db.close());

/** Runs fn and returns the DataError it throws, formatted. */
async function failure(fn: () => Promise<unknown>): Promise<string> {
  const e = await fn().then(
    () => undefined,
    (x: unknown) => x,
  );
  if (!(e instanceof DataError) && !(e instanceof ValidationError)) {
    throw new Error(`expected DataError or ValidationError, got ${String(e)}`);
  }
  return e.message;
}

let n = 0;
const supplier = (ctx: Ctx = A) =>
  svc.insert(ctx, 'supplier', { supplier_name: `Supplier ${++n}` });
const item = (ctx: Ctx = A) =>
  svc.insert(ctx, 'item', { item_code: `I${++n}`, item_name: `Item ${n}`, unit: 'pcs' });

describe('uuidv7', () => {
  it('makes valid, time-ordered ids', () => {
    const ids = Array.from({ length: 100 }, () => uuidv7());
    expect(ids.every(isUuid)).toBe(true);
    expect([...ids].sort()).toEqual(ids);
    expect(ids[0]![14]).toBe('7');
  });
});

describe('record service', () => {
  it('inserts and reads a document with child rows', async () => {
    const s = await supplier();
    const i1 = await item();
    const i2 = await item();
    const po = await svc.insert(A, 'purchase_order', {
      supplier: s.id,
      order_date: '2026-12-12',
      lines: [
        { item: i1.id, qty: 2, price: '10.50' },
        { item: i2.id, qty: '1.5', price: 4 },
      ],
    });
    expect(po).toMatchObject({
      supplier: s.id,
      order_date: '2026-12-12',
      version: 1,
      created_by: A.userId,
    });
    expect(po['tenant_id']).toBeUndefined();
    const lines = po['lines'] as Record<string, unknown>[];
    expect(lines.map((l) => [l['idx'], l['item'], l['qty'], l['price']])).toEqual([
      [0, i1.id, '2.000', '10.5000'],
      [1, i2.id, '1.500', '4.0000'],
    ]);
    expect(await svc.get(A, 'purchase_order', po.id)).toEqual(po);
  });

  it('updates with optimistic locking and replaces child rows', async () => {
    const s = await supplier();
    const i1 = await item();
    const pr = await svc.insert(A, 'purchase_request', {
      subject: 'Paper',
      request_date: '2026-12-01',
      lines: [{ item: i1.id, qty: 5 }],
    });
    const keep = (pr['lines'] as { id: string }[])[0]!.id;
    const next = await svc.update(A, 'purchase_request', pr.id, {
      version: 1,
      subject: 'Paper A4',
      lines: [
        { item: i1.id, qty: 1 },
        { id: keep, item: i1.id, qty: 9 },
      ],
    });
    expect(next).toMatchObject({ subject: 'Paper A4', version: 2 });
    const lines = next['lines'] as { id: string; qty: string; idx: number }[];
    expect(lines.map((l) => [l.idx, l.qty])).toEqual([
      [0, '1.000'],
      [1, '9.000'],
    ]);
    expect(lines[1]!.id).toBe(keep);
    expect(
      await failure(() => svc.update(A, 'purchase_request', pr.id, { version: 1, subject: 'x' })),
    ).toBe(`purchase_request DA004 record ${pr.id} is at version 2, not 1`);
    void s;
  });

  it('soft-deletes records', async () => {
    const s = await supplier();
    await svc.remove(A, 'supplier', s.id, 1);
    expect(await svc.get(A, 'supplier', s.id)).toBeUndefined();
    expect(await failure(() => svc.remove(A, 'supplier', s.id))).toMatch(
      /DA003 record .* not found/,
    );
  });

  it('keeps tenants apart', async () => {
    const s = await supplier(A);
    expect(await svc.get(B, 'supplier', s.id)).toBeUndefined();
    expect(
      await failure(() => svc.update(B, 'supplier', s.id, { version: 1, active: false })),
    ).toMatch(/DA003/);
    const inB = await svc.list(B, 'supplier');
    expect(inB.rows.some((r) => r.id === s.id)).toBe(false);
    // A link to another tenant's record is not found either.
    const other = await supplier(B);
    expect(
      await failure(() => svc.insert(A, 'purchase_order', { supplier: other.id, lines: [] })),
    ).toBe(
      `purchase_order.lines DV011 'lines' needs at least one row\npurchase_order.supplier DV010 supplier ${other.id} not found`,
    );
  });

  it('lists with filters, sort and paging', async () => {
    const T: Ctx = { tenantId: uuidv7() };
    for (const [code, active] of [
      ['B', true],
      ['A', true],
      ['C', false],
    ] as const) {
      await svc.insert(T, 'item', { item_code: code, item_name: code, unit: 'kg', active });
    }
    const all = await svc.list(T, 'item', { sort: { field: 'item_code' } });
    expect(all.rows.map((r) => r['item_code'])).toEqual(['A', 'B', 'C']);
    expect(all.total).toBe(3);
    const page = await svc.list(T, 'item', {
      filter: { active: true },
      sort: { field: 'item_code', dir: 'desc' },
      limit: 1,
      offset: 1,
    });
    expect(page).toMatchObject({ total: 2, rows: [{ item_code: 'A' }] });
    expect((await svc.list(T, 'item', { offset: 10 })).total).toBe(3);
    expect(await failure(() => svc.list(T, 'item', { filter: { tenant_id: T.tenantId } }))).toBe(
      "item.tenant_id DA005 cannot filter on 'tenant_id'",
    );
  });

  it('validates all fields at once before writing', async () => {
    expect(
      await failure(() => svc.insert(A, 'supplier', { payment_terms_days: 999, email: 'x' })),
    ).toBe(
      [
        "supplier.supplier_name DV001 'supplier_name' is required",
        "supplier.email DV007 'email' is not a valid email",
        "supplier.payment_terms_days DV005 'payment_terms_days' is 999, max 365",
      ].join('\n'),
    );
    const s = await supplier();
    const i = await item();
    expect(
      await failure(() =>
        svc.insert(A, 'purchase_order', {
          supplier: s.id,
          lines: [{ qty: '1.2345', price: 1 }],
          grand_total: 5,
        }),
      ),
    ).toBe(
      [
        "purchase_order.lines[0].item DV001 'item' is required",
        "purchase_order.lines[0].qty DV008 'qty' allows 3 decimal places",
        "purchase_order.grand_total DV009 'grand_total' is computed",
      ].join('\n'),
    );
    // Defaults: order_date = today (UTC), status = draft, line tax_rate = 20.
    const po = await svc.insert(A, 'purchase_order', {
      supplier: s.id,
      lines: [{ item: i.id, qty: 1, price: 2 }],
    });
    expect(po).toMatchObject({
      order_date: new Date().toISOString().slice(0, 10),
      status: 'draft',
    });
    expect((po['lines'] as Record<string, unknown>[])[0]).toMatchObject({ tax_rate: '20.00' });
    // Readonly fields: refused from callers, allowed for platform writes; the workflow
    // field only changes through transitions, even for platform writes.
    const at = '2026-01-02T03:04:05.000Z';
    expect(
      await failure(() => svc.update(A, 'purchase_order', po.id, { version: 1, approved_at: at })),
    ).toMatch(/^purchase_order\.approved_at DV009 'approved_at' is readonly$/);
    const sys = await svc.update(
      A,
      'purchase_order',
      po.id,
      { version: 1, approved_at: at },
      { system: true },
    );
    expect(sys['approved_at']).toBe(at);
    expect(
      await failure(() =>
        svc.update(A, 'purchase_order', po.id, { version: 2, status: 'sent' }, { system: true }),
      ),
    ).toMatch(/^purchase_order\.status DV014 'status' changes only through transitions \(submit, /);
  });

  it('still maps database-only errors to fields', async () => {
    const s = await supplier();
    expect(
      await failure(() => svc.insert(A, 'supplier', { supplier_name: s['supplier_name'] })),
    ).toBe("supplier.supplier_name DA014 value of 'supplier_name' is already used");
    expect(await failure(() => svc.insert(A, 'supplier', { supplier_name: 'y', fax: '1' }))).toBe(
      "supplier.fax DA002 unknown field 'fax'",
    );
    expect(await failure(() => svc.insert(A, 'nope', {}))).toBe(
      "nope DA001 object 'nope' is not in the spec",
    );
    expect(await failure(() => svc.get(A, 'supplier', '42'))).toBe(
      "supplier DA006 '42' is not a valid id",
    );
  });
});
