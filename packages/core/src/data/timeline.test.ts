// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { createAssignments } from './assignments.js';
import { createComments } from './comments.js';
import { createRecordService, type Ctx } from './records.js';
import { createTimeline, visibleChanges } from './timeline.js';

let db: Db;
let model: SpecModel;
const ctx: Record<'bob' | 'ada' | 'ria' | 'rex', Ctx> = {
  bob: { tenantId: '', roles: ['buyer'] },
  ada: { tenantId: '', roles: ['approver'] },
  ria: { tenantId: '', roles: ['requester'] },
  rex: { tenantId: '', roles: ['requester'] },
};
let supplier = '';
let request = '';

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [who, c] of Object.entries(ctx)) {
    const u = await pf.createUser({ email: `${who}@x.test`, full_name: who.toUpperCase() });
    await pf.addMember(t.id, u.id, c.roles!);
    c.tenantId = t.id;
    c.userId = u.id;
  }
  const svc = createRecordService(db, model);
  const s = await svc.insert(ctx.bob, 'supplier', { supplier_name: 'Acme', tax_id: 'T-1' });
  supplier = s.id as string;
  await svc.update(ctx.bob, 'supplier', supplier, { tax_id: 'T-2', version: 1 });
  await svc.update(ctx.bob, 'supplier', supplier, { phone: '+90 1', version: 2 });
  await createComments(db, model).add(ctx.ada, 'supplier', supplier, 'Looks fine');
  const a = createAssignments(db, model);
  const x = await a.assign(ctx.bob, 'supplier', supplier, {
    user: 'ada@x.test',
    due_date: '2027-01-04',
  });
  await a.update(ctx.ada, 'supplier', supplier, x.id, { done: true });
  const item = await svc.insert(ctx.bob, 'item', { item_code: 'B-1', item_name: 'Bolt' });
  const r = await svc.insert(ctx.ria, 'purchase_request', {
    subject: 'Bolts',
    needed_by: '2027-02-01',
    lines: [{ item: item.id, qty: 1 }],
  });
  request = r.id as string;
  await svc.transition(ctx.ria, 'purchase_request', request, 'submit', 1);
});
afterAll(() => db.close());

describe('activity timeline (faz-15/03a)', () => {
  it('merges changes, comments and assignment events newest first', async () => {
    const page = await createTimeline(db, model).record(ctx.ada, 'supplier', supplier);
    expect(page.next).toBeNull();
    expect(page.data.map((e) => e.kind)).toEqual([
      'assignment_done',
      'assigned',
      'comment',
      'update',
      'update',
      'create',
    ]);
    const [done, assigned, comment, phone, , created] = page.data;
    expect(done).toMatchObject({ user: { email: 'ada@x.test' }, assignee: { name: 'ADA' } });
    expect(assigned).toMatchObject({ user: { name: 'BOB' }, due_date: '2027-01-04' });
    expect(comment).toMatchObject({ body: 'Looks fine', user: { name: 'ADA' } });
    expect(phone!.changes).toEqual({ phone: [null, '+90 1'] });
    expect(created!.changes).toMatchObject({ supplier_name: [null, 'Acme'] });
  });

  it('shows transitions and hides what the reader may not see', async () => {
    const t = createTimeline(db, model);
    const req = await t.record(ctx.ria, 'purchase_request', request);
    expect(req.data[0]).toMatchObject({
      kind: 'transition',
      transition: 'submit',
      changes: { status: ['draft', 'submitted'] },
    });
    await expect(t.record(ctx.rex, 'purchase_request', request)).rejects.toThrow(/DA003/);
    // Requesters read only their own requests: rex sees no activity of ria's.
    expect((await t.object(ctx.rex, 'purchase_request')).data).toEqual([]);
    expect((await t.object(ctx.ria, 'purchase_request')).data.length).toBe(2);

    // A hidden field drops out of changes, and an update of only hidden fields disappears.
    const supplierDef = model.objects.find((o) => o.name === 'supplier')!;
    const taxId = supplierDef.fields.find((f) => f.name === 'tax_id')!;
    const was = taxId.hidden;
    taxId.hidden = true;
    try {
      const rows = {
        name: 'rows',
        type: 'table',
        fields: [{ name: 'a' }, { name: 'b', hidden: true }],
      };
      const def = { ...supplierDef, fields: [rows] } as unknown as typeof supplierDef;
      const one = { n: 1, was: { b: 1 }, is: { b: 2 } };
      expect(visibleChanges(def, { rows: [1, 1, [one]] })).toEqual({});
      expect(
        visibleChanges(def, { rows: [1, 2, [one, { n: 2, is: { a: 3, b: 4 } }, { more: 2 }]] }),
      ).toEqual({ rows: [1, 2, [{ n: 2, is: { a: 3 } }, { more: 2 }]] });
      expect(visibleChanges(def, { rows: [1, 1] })).toEqual({ rows: [1, 1] });
      // A field that left the spec: nobody can say any more whether it was hidden.
      expect(visibleChanges(def, { rows: [1, 1, [{ n: 1, is: { a: 1, gone: 5 } }]] })).toEqual({
        rows: [1, 1, [{ n: 1, is: { a: 1 } }]],
      });
      expect(visibleChanges(supplierDef, { tax_id: ['a', 'b'], phone: [null, 'x'] })).toEqual({
        phone: [null, 'x'],
      });
      const kinds = (await t.record(ctx.bob, 'supplier', supplier)).data.map((e) => e.kind);
      expect(kinds.filter((k) => k === 'update')).toHaveLength(1);
      const created = (await t.record(ctx.bob, 'supplier', supplier)).data.at(-1)!;
      expect(created.changes).not.toHaveProperty('tax_id');
    } finally {
      taxId.hidden = was;
    }
  });

  it('pages with a cursor across the whole object', async () => {
    const t = createTimeline(db, model);
    const all = (await t.object(ctx.bob, 'supplier')).data.map((e) => e.id);
    const ids: string[] = [];
    let before: string | undefined;
    do {
      const p = await t.object(ctx.bob, 'supplier', { limit: 2, ...(before ? { before } : {}) });
      ids.push(...p.data.map((e) => e.id));
      before = p.next ?? undefined;
    } while (before);
    expect(ids).toEqual(all);
    expect(all.length).toBe(6);
    // An import writes many events at one moment: no page repeats or skips one.
    await db.query(sql`UPDATE sd_core.audit SET at = '2026-01-02T03:04:05.123457Z'
      WHERE object = 'supplier'`);
    const same: string[] = [];
    before = undefined;
    do {
      const p = await t.object(ctx.bob, 'supplier', { limit: 1, ...(before ? { before } : {}) });
      same.push(...p.data.map((e) => e.id));
      before = p.next ?? undefined;
    } while (before);
    expect(same).toHaveLength(6);
    expect(new Set(same)).toEqual(new Set(all));
    await expect(t.object(ctx.bob, 'supplier', { before: 'x' })).rejects.toThrow(/PL023/);
    await expect(t.object(ctx.bob, 'nope')).rejects.toThrow(/DA001/);
  });
});
