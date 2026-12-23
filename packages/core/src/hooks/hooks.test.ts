// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx } from '../data/records.js';
import { uuidv7 } from '../data/uuid.js';
import { loadHooks } from './load.js';
import { HookError, HookFailure, type HookContext, type HookFn, type Hooks } from './types.js';

const APP = fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url));
let db: Db;
let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(APP)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
});
afterAll(() => db.close());

const ctx = (): Ctx => ({ tenantId: uuidv7(), userId: uuidv7(), roles: ['buyer'] });

describe('hooks of the purchasing example', () => {
  it('loads the named exports and runs them on save', async () => {
    const hooks = await loadHooks(APP, model);
    expect(Object.keys(hooks.get('purchase_order')!)).toEqual(['before_save', 'after_save']);
    const svc = createRecordService(db, model, { hooks });
    const c = ctx();
    const s = await svc.insert(c, 'supplier', { supplier_name: 'Acme' });
    const i = await svc.insert(c, 'item', { item_code: 'B', item_name: 'Bolt', unit: 'pcs' });
    const bad = await svc
      .insert(c, 'purchase_order', {
        supplier: s.id,
        order_date: '2027-02-01',
        delivery_date: '2027-01-31',
        lines: [{ item: i.id, qty: '1', price: '2.50' }],
      })
      .catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(HookFailure);
    expect((bad as HookFailure).message).toBe(
      'purchase_order.delivery_date PO001 delivery date 2027-01-31 is before the order date',
    );
    // The failed write left nothing behind.
    expect((await svc.list(c, 'purchase_order')).total).toBe(0);

    await svc.insert(c, 'purchase_order', {
      supplier: s.id,
      lines: [{ item: i.id, qty: '1', price: '2.50' }],
    });
    expect((await svc.get(c, 'item', i.id))!['last_price']).toBe('2.5000');
  });
});

describe('hook events', () => {
  const calls: string[] = [];
  const hook =
    (name: string, effect?: HookFn): HookFn =>
    async (c, doc, prev) => {
      calls.push(
        `${name} ${c.event} ${String(doc['item_name'])}${prev ? ` (was ${String(prev['item_name'])})` : ''}`,
      );
      await effect?.(c, doc, prev);
    };
  const hooks = (
    fns: Partial<Record<'before_save' | 'after_save' | 'before_delete' | 'after_delete', HookFn>>,
  ): Hooks =>
    new Map([
      [
        'item',
        Object.fromEntries(Object.entries(fns).map(([e, fn]) => [e, [{ name: `h_${e}`, fn }]])),
      ],
    ]);

  it('runs before/after save and delete with prev, and keeps before_save changes', async () => {
    calls.length = 0;
    const svc = createRecordService(db, model, {
      hooks: hooks({
        before_save: hook('a', (_c, doc) => {
          doc['description'] = `checked ${String(doc['item_code'])}`;
        }),
        after_save: hook('b'),
        before_delete: hook('c'),
        after_delete: hook('d'),
      }),
    });
    const c = ctx();
    const i = await svc.insert(c, 'item', { item_code: 'X', item_name: 'One', unit: 'pcs' });
    expect(i['description']).toBe('checked X');
    const u = await svc.update(c, 'item', i.id, { version: i.version, item_name: 'Two' });
    await svc.remove(c, 'item', u.id, u.version);
    expect(calls).toEqual([
      'a before_save One',
      'b after_save One',
      'a before_save Two (was One)',
      'b after_save Two (was One)',
      'c before_delete Two',
      'd after_delete Two',
    ]);
  });

  it('rolls back on any hook error and names the hook', async () => {
    const svc = createRecordService(db, model, {
      hooks: hooks({
        after_save: () => {
          throw new Error('disk full\nstack...');
        },
      }),
    });
    const c = ctx();
    const e = await svc
      .insert(c, 'item', { item_code: 'Y', item_name: 'Y', unit: 'pcs' })
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(HookError);
    expect((e as Error).message).toBe('hook h_after_save (item after_save) failed: disk full');
    expect((await svc.list(c, 'item')).total).toBe(0);
  });

  it('sends a notification the hook did not await, inside the transaction', async () => {
    const sent: string[] = [];
    let open = true;
    const svc = createRecordService(db, model, {
      hooks: hooks({
        after_save: (c) => {
          void c.notify({ user: uuidv7() }, 'New item');
        },
      }),
      notifier: {
        notify: async (_tx, n) => {
          await new Promise((r) => setTimeout(r, 20));
          sent.push(`${n.title} ${open}`);
        },
      },
    });
    await svc.insert(ctx(), 'item', { item_code: 'N', item_name: 'N', unit: 'pcs' });
    open = false;
    expect(sent).toEqual(['New item true']);
  });

  it('keeps ctx.records calls that nobody awaits in the write (D-201)', async () => {
    const c0 = ctx();
    const make = (code: string, fn: HookFn) =>
      createRecordService(db, model, { hooks: hooks({ after_save: fn }) }).insert(c0, 'item', {
        item_code: code,
        item_name: code,
        unit: 'pcs',
      });
    const plain = createRecordService(db, model);
    const named = async (code: string) =>
      (await plain.list(c0, 'item', { filter: { item_code: code } })).total;
    // The hook calls itself for each item it adds: only the first adds more.
    const forgets =
      (row: (code: string) => Record<string, unknown>): HookFn =>
      (c, doc) => {
        if (String(doc['item_code']).includes('-')) return;
        for (const n of ['1', '2']) void c.records.insert('item', row(`${doc['item_code']}-${n}`));
      };
    await make(
      'FG',
      forgets((code) => ({ item_code: code, item_name: code, unit: 'pcs' })),
    );
    expect([await named('FG-1'), await named('FG-2')]).toEqual([1, 1]);
    // One that fails fails the write, and nothing of it stays.
    await expect(
      make(
        'FB',
        forgets((code) => ({ item_code: code, unit: 'pcs' })),
      ),
    ).rejects.toThrow(/item\.item_name DV001/);
    expect(await named('FB')).toBe(0);
    // What the hook catches itself is its own business.
    await make('FC', async (c) => {
      await c.records.insert('item', {}).catch(() => undefined);
    });
    expect(await named('FC')).toBe(1);
  });

  it('refuses calls after the hook ended', async () => {
    let late: HookContext | undefined;
    await createRecordService(db, model, {
      hooks: hooks({ after_save: (c) => void (late = c) }),
    }).insert(ctx(), 'item', { item_code: 'LT', item_name: 'LT', unit: 'pcs' });
    await expect(late!.records.list('item')).rejects.toThrow(
      "ctx.records.list('item') was called after the hook ended",
    );
  });

  it('says what is wrong with a call of ctx.records', async () => {
    const attempt = (fn: HookFn) =>
      createRecordService(db, model, { hooks: hooks({ before_save: fn }) })
        .insert(ctx(), 'item', { item_code: 'Z', item_name: 'Z', unit: 'pcs' })
        .then(
          () => 'saved',
          (e: unknown) => (e as Error).message,
        );
    expect(
      await attempt(async (c) => {
        await c.records.list('item', { unit: 'kg' } as never);
      }),
    ).toMatch(
      /failed: ctx\.records\.list\('item'\): unknown key 'unit'; write \{ filter: \{ unit: value \} \}/,
    );
    expect(
      await attempt(async (c) => {
        await c.records.list('item', 'unit=kg' as never);
      }),
    ).toMatch(/the query is an object/);
    expect(
      await attempt(async (c) => {
        await c.records.update('item', uuidv7(), { version: undefined } as never);
      }),
    ).toMatch(/ctx\.records\.update\('item'\): version is the number read/);
  });

  it('updates another record without its version over the newest state', async () => {
    const me = ctx();
    const plain = createRecordService(db, model);
    const unit = { item_name: 'Cable', unit: 'pcs' };
    const other = await plain.insert(me, 'item', { item_code: 'L1', ...unit });
    const svc = createRecordService(db, model, {
      hooks: hooks({
        after_save: async (c, doc) => {
          if (doc['item_code'] !== 'L2') return;
          const seen = await c.records.get('item', other.id);
          await c.records.update('item', other.id, { item_name: 'First' });
          // Read before the first update: without a version it still goes through.
          const again = await c.records.update('item', other.id, { item_name: 'Second' });
          expect(again.version).toBe(seen!.version + 2);
          await expect(
            c.records.update('item', other.id, { version: seen!.version, item_name: 'Old' }),
          ).rejects.toMatchObject({ code: 'DA004' });
          await expect(
            c.records.update('item', uuidv7(), { item_name: 'None' }),
          ).rejects.toMatchObject({ code: 'DA003' });
        },
      }),
    });
    await svc.insert(me, 'item', { item_code: 'L2', ...unit });
    expect((await plain.get(me, 'item', other.id))?.['item_name']).toBe('Second');
  });

  it('lets hooks write other records in the same transaction with full access', async () => {
    const svc = createRecordService(db, model, {
      hooks: hooks({
        after_save: async (c, doc) => {
          if (doc['item_code'] === 'P')
            await c.records.insert('item', { item_code: 'P2', item_name: 'Spare', unit: 'pcs' });
        },
      }),
    });
    const c: Ctx = { ...ctx(), roles: ['buyer'] };
    await svc.insert(c, 'item', { item_code: 'P', item_name: 'Part', unit: 'pcs' });
    expect(
      (await svc.list(c, 'item', { sort: { field: 'item_code' } })).rows.map((r) => r['item_code']),
    ).toEqual(['P', 'P2']);
  });
});
