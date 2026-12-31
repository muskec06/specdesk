// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpec, loadSpecDir, type ObjectDef } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { computePlan, computeRows, computeTop } from './compute.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { ValidationError } from './validate.js';
import { uuidv7 } from './uuid.js';

const now = new Date('2027-01-10T00:00:00Z');

function objectOf(fields: string): ObjectDef {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: x\ncurrency: EUR\n' },
    { path: 'objects/doc.yaml', text: `object: doc\nfields:\n${fields}` },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!.objects[0]!;
}

describe('compute plan', () => {
  it('orders fields by dependency and rounds to field places', () => {
    const def = objectOf(
      [
        '  total: { type: money, computed: "net + tax" }',
        '  tax: { type: money, computed: "round(net * 0.2, 2)" }',
        '  net: { type: money, computed: "sum(lines.amount)" }',
        '  n: { type: int, computed: "count(lines)" }',
        '  avg_qty: { type: decimal, scale: 2, computed: "avg(lines.qty)" }',
        '  lines:',
        '    type: table',
        '    fields:',
        '      qty: decimal',
        '      price: money',
        '      amount: { type: money, computed: "qty * price" }',
        '',
      ].join('\n'),
    );
    expect(computePlan(def).top.map((s) => s.field.name)).toEqual([
      'net',
      'tax',
      'total',
      'n',
      'avg_qty',
    ]);
    const rows = computeRows(
      def,
      'lines',
      [
        { qty: '3', price: '0.333' },
        { qty: '1', price: null },
      ],
      now,
      {},
    );
    expect(rows.map((r) => r['amount'])).toEqual(['1.00', null]);
    expect(computeTop(def, { lines: rows }, now)).toEqual({
      net: '1.00',
      tax: '0.20',
      total: '1.20',
      n: 2,
      avg_qty: '2.00',
    });
    expect(computeTop(def, { lines: [] }, now)).toEqual({
      net: '0.00',
      tax: '0.00',
      total: '0.00',
      n: 0,
      avg_qty: null,
    });
  });
});

describe('stored computed fields', () => {
  const ctx: Ctx = { tenantId: uuidv7(), userId: uuidv7() };
  let db: Db;
  let svc: RecordService;

  beforeAll(async () => {
    const model = (
      await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
    ).model!;
    db = await testDb();
    await applyMigration(db, toPhysical(model));
    svc = createRecordService(db, model);
  });
  afterAll(() => db.close());

  it('stores totals on insert and recomputes them on update', async () => {
    const s = await svc.insert(ctx, 'supplier', { supplier_name: 'Acme' });
    const i = await svc.insert(ctx, 'item', { item_code: 'B', item_name: 'Bolt', unit: 'pcs' });
    const po = await svc.insert(ctx, 'purchase_order', {
      supplier: s.id,
      lines: [
        { item: i.id, qty: '2', price: '10.005', tax_rate: '20' },
        { item: i.id, qty: '1', price: '5' },
      ],
    });
    const lines = po['lines'] as Record<string, unknown>[];
    expect(lines.map((l) => l['amount'])).toEqual(['20.0100', '5.0000']);
    expect([po['subtotal'], po['tax_total'], po['grand_total']]).toEqual([
      '25.0100',
      '5.0000',
      '30.0100',
    ]);
    // A patch without lines keeps them and still recomputes from the stored rows.
    const notes = await svc.update(ctx, 'purchase_order', po.id, {
      version: po.version,
      notes: 'x',
    });
    expect(notes['grand_total']).toBe('30.0100');
    const changed = await svc.update(ctx, 'purchase_order', po.id, {
      version: notes.version,
      lines: [{ item: i.id, qty: '4', price: '2.50', tax_rate: '0' }],
    });
    expect([changed['subtotal'], changed['tax_total'], changed['grand_total']]).toEqual([
      '10.0000',
      '0.0000',
      '10.0000',
    ]);
    const history = await svc.history(ctx, 'purchase_order', po.id);
    expect(history[0]!.changes).toMatchObject({ grand_total: ['30.0100', '10.0000'] });
  });

  it('never accepts computed values from the client', async () => {
    const e = await svc
      .insert(ctx, 'purchase_request', { subject: 'x', estimated_total: '1', lines: [] })
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ValidationError);
    expect((e as ValidationError).issues.map((i) => i.code)).toContain('DV009');
  });
});

describe('fetched values and link filters', () => {
  const ctx: Ctx = { tenantId: uuidv7(), userId: uuidv7() };
  let db: Db;
  let svc: RecordService;

  beforeAll(async () => {
    const model = (
      await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
    ).model!;
    db = await testDb();
    await applyMigration(db, toPhysical(model));
    svc = createRecordService(db, model);
  });
  afterAll(() => db.close());

  it('fills empty fetched fields from the linked record, before computing', async () => {
    const s = await svc.insert(ctx, 'supplier', { supplier_name: 'Acme' });
    const priced = await svc.insert(
      ctx,
      'item',
      { item_code: 'P', item_name: 'Priced', unit: 'pcs', last_price: '4.50' },
      { system: true },
    );
    const bare = await svc.insert(ctx, 'item', {
      item_code: 'N',
      item_name: 'No price',
      unit: 'pcs',
    });
    const po = await svc.insert(ctx, 'purchase_order', {
      supplier: s.id,
      lines: [
        { item: priced.id, qty: '2' },
        { item: priced.id, qty: '1', price: '3.00' },
      ],
    });
    const lines = po['lines'] as Record<string, unknown>[];
    expect(lines.map((l) => [l['price'], l['amount']])).toEqual([
      ['4.5000', '9.0000'],
      ['3.0000', '3.0000'],
    ]);
    expect(po['subtotal']).toBe('12.0000');
    const e = await svc
      .insert(ctx, 'purchase_order', { supplier: s.id, lines: [{ item: bare.id, qty: '1' }] })
      .catch((x: unknown) => x);
    expect((e as ValidationError).message).toBe(
      "purchase_order.lines[0].price DV001 'price' is required (nothing to fetch from item.last_price)",
    );
  });

  it('refuses links that do not match the field filter', async () => {
    const off = await svc.insert(ctx, 'supplier', { supplier_name: 'Closed', active: false });
    const i = await svc.insert(ctx, 'item', { item_code: 'X', item_name: 'X', unit: 'pcs' });
    const e = await svc
      .insert(ctx, 'purchase_order', {
        supplier: off.id,
        lines: [{ item: i.id, qty: '1', price: '1' }],
      })
      .catch((x: unknown) => x);
    expect((e as ValidationError).issues).toEqual([
      {
        target: 'purchase_order.supplier',
        code: 'DV013',
        message: 'supplier Closed does not match active=true',
      },
    ]);
  });
});
