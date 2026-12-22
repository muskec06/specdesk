// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx } from './records.js';
import { creationOrder, matching, sampleData } from './sample.js';
import { uuidv7 } from './uuid.js';

let db: Db;
let model: SpecModel;

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
});
afterAll(() => db.close());

describe('sampleData', () => {
  it('orders objects by required links', () => {
    const order = creationOrder(model).map((o) => o.name);
    expect(order.indexOf('supplier')).toBeLessThan(order.indexOf('purchase_order'));
    expect(order.indexOf('item')).toBeLessThan(order.indexOf('purchase_request'));
  });

  it('fills every object with valid, deterministic records', async () => {
    const svc = createRecordService(db, model);
    const a: Ctx = { tenantId: uuidv7() };
    const b: Ctx = { tenantId: uuidv7() };
    const made = await sampleData(svc, model, a, { perObject: 4 });
    expect([...made].map(([o, d]) => `${o}:${d.length}`).sort()).toEqual([
      'contact:4',
      'item:4',
      'purchase_order:4',
      'purchase_request:4',
      'supplier:4',
    ]);
    const again = await sampleData(svc, model, b, { perObject: 4 });
    // Same seed, same values (ids differ).
    const names = (docs: Record<string, unknown>[]) =>
      docs.map((d) => [d['item_code'], d['item_name']]);
    expect(names(again.get('item')!)).toEqual(names(made.get('item')!));
    expect(made.get('purchase_order')![0]!['record_name']).toBe('PO-2027-00001');
    const lines = made.get('purchase_order')![0]!['lines'] as unknown[];
    expect(lines.length).toBeGreaterThan(0);
    // Values the spec suggests, in turn.
    const want = model.objects.find((o) => o.name === 'supplier')!.fields.find((f) => f.sample)!;
    expect(made.get('supplier')!.map((d) => d[want.name])).toEqual(want.sample!.slice(0, 4));
  });

  it('spreads records over weeks and workflow states, by people with the roles', async () => {
    const svc = createRecordService(db, model);
    const pf = createPlatform(db);
    const ctx: Ctx = { tenantId: (await pf.createTenant('Demo')).id };
    const person = async (role: string) => {
      const u = await pf.createUser({ email: `${role}@example.com` });
      await pf.addMember(ctx.tenantId, u.id, [role]);
      return u.id;
    };
    const [buyer, approver] = [await person('buyer'), await person('approver')];
    const now = new Date('2027-01-15T09:00:00Z');
    const madeAt: number[] = [];
    const made = await sampleData(svc, model, ctx, {
      perObject: 6,
      now,
      userOf: (roles) =>
        roles.includes('buyer') ? buyer : roles.includes('approver') ? approver : undefined,
      history: (object, _id, at) => {
        if (object === 'purchase_order') madeAt.push(at.getTime());
        return Promise.resolve();
      },
    });
    const orders = made.get('purchase_order')!;
    const states = model.objects
      .find((o) => o.name === 'purchase_order')!
      .fields.find((f) => f.name === 'status')!.options!;
    expect(orders.map((d) => d['status'])).toEqual(states.map((s) => s.value));
    expect(madeAt).toEqual([...madeAt].sort((a, b) => a - b));
    expect(madeAt.at(-1)! - madeAt[0]!).toBeGreaterThan(30 * 86_400_000);
    expect(madeAt.at(-1)!).toBeLessThanOrEqual(now.getTime());
    // An order is dated the day it was made and delivered later.
    for (const [i, d] of orders.entries()) {
      const day = new Date(madeAt[i]!).toISOString().slice(0, 10);
      expect(d['order_date']).toBe(day);
      if (d['delivery_date']) expect(String(d['delivery_date']) > day).toBe(true);
    }
    expect(orders.find((d) => d['status'] === 'approved')!['created_by']).toBe(buyer);
  });
});

describe('matching', () => {
  const doc = (id: string, rest: Record<string, unknown>) =>
    ({ id, record_name: id, version: 1, ...rest }) as Parameters<typeof matching>[0][number];
  const pool = [doc('a', { active: true }), doc('b', { active: false }), doc('c', {})];
  it('keeps records that meet plain field=value terms of a link filter', () => {
    expect(matching(pool, undefined)).toHaveLength(3);
    expect(matching(pool, 'active=true').map((d) => d.id)).toEqual(['a']);
    const mine = [doc('d', { owner: 'u1' }), doc('e', { owner: 'u2' })];
    expect(matching(mine, 'owner=$user', 'u2').map((d) => d.id)).toEqual(['e']);
  });
});
