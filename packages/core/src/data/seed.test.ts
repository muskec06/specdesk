// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/index.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx } from './records.js';
import { SAMPLE_NOW } from './sample.js';
import { seedBulk } from './seed.js';
import { uuidv7 } from './uuid.js';

let db: Db;
let model: SpecModel;
const ctx: Ctx = {
  tenantId: uuidv7(),
  userId: uuidv7(),
  roles: ['buyer', 'approver', 'requester'],
};

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
});
afterAll(() => db.close());

describe('seedBulk (D-128)', () => {
  it('writes many valid records with lines, computed totals and spread dates', async () => {
    const svc = createRecordService(db, model);
    const seen: number[] = [];
    const r = await seedBulk(db, svc, model, ctx, 'purchase_order', {
      count: 250,
      pool: 4,
      chunk: 100,
      progress: (n) => seen.push(n),
    });
    expect(seen).toEqual([100, 200, 250]);
    expect(r.rows).toBe(250);
    expect(r.pool['supplier']).toBe(4);
    expect(r.children['lines']).toBeGreaterThan(250);

    const list = await svc.list(ctx, 'purchase_order', { limit: 500 });
    expect(list.total).toBe(254);
    // Through the record service: lines load, totals match them, names follow the series.
    const one = list.rows.find((d) => d.record_name.startsWith('PO-B'))!;
    const doc = (await svc.get(ctx, 'purchase_order', one.id))!;
    const lines = doc['lines'] as { amount: string }[];
    expect(lines.length).toBeGreaterThan(0);
    const sum = lines.reduce((s, l) => s + Number(l.amount), 0);
    expect(Number(doc['subtotal'])).toBeCloseTo(sum, 2);
    const [span] = await db.query<{ days: number }>(
      sql`SELECT (max(order_date) - min(order_date))::int AS days FROM app_purchasing.purchase_order`,
    );
    expect(span!.days).toBeGreaterThan(600);
    const [late] = await db.query<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM app_purchasing.purchase_order WHERE order_date > ${SAMPLE_NOW.toISOString().slice(0, 10)}::date + 40`,
    );
    expect(late!.n).toBe(0);
  });

  it('seeds again, and an object with unique fields, beside the records there (faz-16/05)', async () => {
    const svc = createRecordService(db, model);
    const total = async (o: string) => (await svc.list(ctx, o, { limit: 1 })).total;
    const orders = await total('purchase_order');
    const items = await total('item');
    await seedBulk(db, svc, model, ctx, 'purchase_order', { count: 30, pool: 4 });
    expect(await total('purchase_order')).toBe(orders + 30);
    const suppliers = await total('supplier');
    await seedBulk(db, svc, model, ctx, 'supplier', { count: 40, pool: 4 });
    expect(await total('supplier')).toBe(suppliers + 40);
    expect(await total('item')).toBe(items); // the pool is reused
  });
});
