// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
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
