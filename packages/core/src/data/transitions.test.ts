// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import type { HookDoc, Hooks } from '../hooks/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { DataError } from './errors.js';
import { createRecordService, type Ctx, type Doc, type RecordService } from './records.js';
import { uuidv7 } from './uuid.js';
import { ValidationError } from './validate.js';

const buyer: Ctx = { tenantId: '', roles: ['buyer'] };
const approver: Ctx = { tenantId: '', roles: ['approver'] };

let db: Db;
let svc: RecordService;
let model: SpecModel;
const seen: string[] = [];

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)),
  );
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('T');
  for (const [ctx, email] of [
    [buyer, 'b@x.io'],
    [approver, 'a@x.io'],
  ] as const) {
    const u = await pf.createUser({ email, password: 'pw-123456' });
    await pf.addMember(tenant.id, u.id, ctx.roles!);
    ctx.tenantId = tenant.id;
    ctx.userId = u.id;
  }
  // A transition hook (D-073): sees the new state, may change fields or refuse.
  const hooks: Hooks = new Map([
    [
      'purchase_order',
      {
        transitions: {
          receive: {
            name: 'stamp',
            fn: async (ctx, doc: HookDoc, prev?: HookDoc) => {
              seen.push(
                `${ctx.event}:${ctx.transition}:${String(prev?.['status'])}->${String(doc['status'])}`,
              );
              if (doc['notes'] === 'refuse') ctx.fail('notes', 'PO002', 'not today');
              if (doc['notes'] === 'itself')
                await ctx.records.update('purchase_order', doc['id'] as string, { notes: 'x' });
              doc['notes'] = 'received in full';
            },
          },
        },
      },
    ],
  ]);
  svc = createRecordService(db, model, { hooks });
});
afterAll(() => db.close());

async function failure(fn: () => Promise<unknown>): Promise<string> {
  const e = await fn().then(
    () => undefined,
    (x: unknown) => x,
  );
  if (!(e instanceof DataError) && !(e instanceof ValidationError))
    throw new Error(`expected DataError or ValidationError, got ${String(e)}`);
  return e instanceof DataError ? `${e.target} ${e.code} ${e.detail}` : e.message;
}

async function order(price = '10.00', extra: Record<string, unknown> = {}): Promise<Doc> {
  const sup = await svc.insert(buyer, 'supplier', { supplier_name: `S ${uuidv7()}` });
  const item = await svc.insert(buyer, 'item', {
    item_code: uuidv7().slice(-8),
    item_name: 'Bolt',
  });
  return svc.insert(buyer, 'purchase_order', {
    supplier: sup.id,
    lines: [{ item: item.id, qty: 2, price }],
    ...extra,
  });
}

describe('workflow transitions', () => {
  it('starts in the initial state and runs transitions with set, version and audit', async () => {
    const po = await order();
    expect(po['status']).toBe('draft');
    const sub = await svc.transition(buyer, 'purchase_order', po.id, 'submit', po.version);
    expect(sub).toMatchObject({ status: 'pending_approval', version: 2 });
    const now = new Date('2026-05-06T07:08:09.000Z');
    const ok = await svc.transition(approver, 'purchase_order', po.id, 'approve', 2, { now });
    expect(ok).toMatchObject({
      status: 'approved',
      approved_by: approver.userId,
      approved_at: '2026-05-06T07:08:09.000Z',
      version: 3,
    });
    const h = await svc.history(buyer, 'purchase_order', po.id);
    expect(h.map((e) => [e.action, e.transition])).toEqual([
      ['transition', 'approve'],
      ['transition', 'submit'],
      ['insert', undefined],
    ]);
    expect(h[0]!.changes['status']).toEqual(['pending_approval', 'approved']);
  });

  it('saves values with a transition, or neither', async () => {
    const po = await order();
    const run = (name: string, values: Record<string, unknown>) =>
      svc.transition(buyer, 'purchase_order', po.id, name, po.version, { values });
    // The transition is refused after the values were written: both are rolled back.
    expect(await failure(() => run('send', { notes: 'Fast' }))).toMatch(/DV015/);
    expect(await failure(() => run('submit', { status: 'approved' }))).toMatch(/status DV014/);
    expect(await svc.get(buyer, 'purchase_order', po.id)).toMatchObject({ version: 1 });
    const done = await run('submit', { notes: 'Fast' });
    expect(done).toMatchObject({ notes: 'Fast', status: 'pending_approval', version: 3 });
    const h = await svc.history(buyer, 'purchase_order', po.id);
    expect(h.map((e) => e.action)).toEqual(['transition', 'update', 'insert']);
    const stale = () =>
      svc.transition(buyer, 'purchase_order', po.id, 'submit', 1, { values: { notes: 'x' } });
    expect(await failure(stale)).toMatch(/DA004/);
  });

  it('refuses the wrong state, role, condition, missing field and stale version', async () => {
    const po = await order();
    expect(
      await failure(() => svc.transition(approver, 'purchase_order', po.id, 'approve', 1)),
    ).toBe("purchase_order.status DV015 'approve' runs from pending_approval, not draft");
    await svc.transition(buyer, 'purchase_order', po.id, 'submit', 1);
    expect(await failure(() => svc.transition(buyer, 'purchase_order', po.id, 'approve', 2))).toBe(
      "purchase_order PE001 'approve' needs role approver",
    );
    expect(
      await failure(() => svc.transition(approver, 'purchase_order', po.id, 'approve', 1)),
    ).toBe(`purchase_order DA004 record ${po.id} is at version 2, not 1`);
    expect(await failure(() => svc.transition(buyer, 'purchase_order', po.id, 'nope', 2))).toBe(
      "purchase_order DA007 'nope' is not a transition of purchase_order",
    );

    const free = await order('0.00');
    await svc.transition(buyer, 'purchase_order', free.id, 'submit', 1);
    expect(
      await failure(() => svc.transition(approver, 'purchase_order', free.id, 'approve', 2)),
    ).toBe("purchase_order DV016 'approve' needs grand_total > 0");

    await svc.transition(approver, 'purchase_order', po.id, 'approve', 2);
    expect(await failure(() => svc.transition(buyer, 'purchase_order', po.id, 'send', 3))).toBe(
      "purchase_order.delivery_date DV017 'delivery_date' is required for 'send'",
    );
    expect((await svc.get(buyer, 'purchase_order', po.id))!['version']).toBe(3);
  });

  it('lists transitions from the current state with blockers per user', async () => {
    const po = await order('0.00');
    await svc.transition(buyer, 'purchase_order', po.id, 'submit', 1);
    const forApprover = await svc.transitions(approver, 'purchase_order', po.id);
    expect(forApprover.map((t) => [t.name, t.allowed, t.blockers.map((b) => b.code)])).toEqual([
      ['approve', false, ['DV016']],
      ['send_back', true, []],
      ['cancel', false, ['PE001']],
    ]);
    expect(forApprover[0]!.label).toEqual({ en: 'Approve', tr: 'Onayla' });
  });

  it('runs the transition hook inside the transaction; a failure rolls back', async () => {
    const po = await order('5.00', { delivery_date: '2030-01-01', notes: 'refuse' });
    await svc.transition(buyer, 'purchase_order', po.id, 'submit', 1);
    await svc.transition(approver, 'purchase_order', po.id, 'approve', 2);
    await svc.transition(buyer, 'purchase_order', po.id, 'send', 3);
    const err = await svc
      .transition(buyer, 'purchase_order', po.id, 'receive', 4)
      .catch((e: unknown) => e);
    expect(String(err)).toContain('purchase_order.notes PO002 not today');
    expect((await svc.get(buyer, 'purchase_order', po.id))!['status']).toBe('sent');
    // Sent orders are locked for people (D-253), not for code of the app.
    const code = { tenantId: buyer.tenantId };
    const fixed = await svc.update(code, 'purchase_order', po.id, { version: 4, notes: '' });
    // The record is written after the hook: a write of its own would look like somebody else's.
    const wrong = await svc.update(code, 'purchase_order', po.id, {
      version: fixed.version,
      notes: 'itself',
    });
    const own = await svc
      .transition(buyer, 'purchase_order', po.id, 'receive', wrong.version)
      .catch((e: unknown) => String(e));
    expect(own).toContain("ctx.records.update('purchase_order'): this record is written after");
    const last = await svc.update(code, 'purchase_order', po.id, {
      version: wrong.version,
      notes: '',
    });
    const done = await svc.transition(buyer, 'purchase_order', po.id, 'receive', last.version);
    expect(done).toMatchObject({ status: 'received', notes: 'received in full' });
    expect(seen.at(-1)).toBe('transition:receive:sent->received');
  });
});
