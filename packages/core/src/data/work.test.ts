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
import { createAssignments, type Assignments } from './assignments.js';
import { createComments } from './comments.js';
import { createProposals, type Proposals } from './proposals.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { createOpenWatches } from './open-watches.js';
import { myApprovals, myWork } from './work.js';

let db: Db;
let model: SpecModel;
let svc: RecordService;
let assignments: Assignments;
let proposals: Proposals;
const ctx: Record<'bob' | 'ada' | 'ria', Ctx> = {
  bob: { tenantId: '', roles: ['buyer'] },
  ada: { tenantId: '', roles: ['approver'] },
  ria: { tenantId: '', roles: ['requester'] },
};
/** Trusted code of the tenant: no roles, full access. */
const trusted = (): Ctx => ({ tenantId: ctx.bob.tenantId, userId: ctx.bob.userId! });
const work = (c: Ctx) =>
  myWork(c, {
    assignments,
    proposals,
    watches: createOpenWatches(db, model),
    approvals: (x) => myApprovals(db, model, svc, x),
  });

beforeAll(async () => {
  model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [who, c] of Object.entries(ctx)) {
    const u = await pf.createUser({ email: `${who}@x.test`, full_name: who });
    await pf.addMember(t.id, u.id, c.roles!);
    c.tenantId = t.id;
    c.userId = u.id;
  }
  svc = createRecordService(db, model);
  assignments = createAssignments(db, model);
  proposals = createProposals(db, model, {
    records: (tx) => createRecordService(tx, model),
    comments: (tx) => createComments(tx, model),
  });
});
afterAll(() => db.close());

describe('my work (faz-17/03)', () => {
  it('lists open assignments across objects by due date, with titles', async () => {
    const acme = await svc.insert(ctx.bob, 'supplier', { supplier_name: 'Acme' });
    const bolt = await svc.insert(ctx.bob, 'supplier', { supplier_name: 'Bolt' });
    const item = await svc.insert(ctx.bob, 'item', { item_code: 'I-1', item_name: 'Nut' });
    const to = async (object: string, id: string, due_date: string | null, user = 'bob@x.test') =>
      assignments.assign(ctx.bob, object, id, { user, due_date });
    await to('supplier', bolt.id, null);
    await to('item', item.id, '2027-02-01');
    const first = await to('supplier', acme.id, '2026-01-01');
    await to('supplier', acme.id, '2025-01-01', 'ada@x.test');

    const mine = async () => (await work(ctx.bob)).assignments.map((a) => a.title);
    const nut = String(item[model.objects.find((o) => o.name === 'item')!.title_field!]);
    expect(await mine()).toEqual(['Acme', nut, 'Bolt']);
    expect((await work(ctx.ada)).assignments).toMatchObject([{ title: 'Acme', mine: true }]);
    expect((await work(ctx.ria)).assignments).toEqual([]);

    // Done, on a deleted record, or outside the key's or role's reach: not listed.
    await assignments.update(ctx.bob, 'supplier', acme.id, first.id, { done: true });
    await svc.remove(trusted(), 'supplier', bolt.id);
    expect(await mine()).toEqual([nut]);
    expect(
      (await work({ ...ctx.bob, limits: { read: ['supplier'], write: [] } })).assignments,
    ).toEqual([]);
    expect((await work({ ...ctx.bob, roles: [] })).assignments).toEqual([]);
    expect(await assignments.mine({ ...ctx.bob, tenantId: ctx.bob.userId! }, 10)).toEqual([]);
    expect(await assignments.mine(ctx.bob, 0)).toEqual([]);
  });

  it('leaves out records the user can no longer read (own rows)', async () => {
    const item = (await svc.list(ctx.bob, 'item')).rows[0]!.id;
    const lines = [{ item, qty: 1 }];
    const own = await svc.insert(ctx.ria, 'purchase_request', { subject: 'Chairs', lines });
    await assignments.assign(trusted(), 'purchase_request', own.id, {
      user: 'ria@x.test',
    });
    expect((await work(ctx.ria)).assignments.map((a) => a.title)).toHaveLength(1);
    // The same assignment on a record someone else made: the row rule hides it.
    const other = await svc.insert(trusted(), 'purchase_request', { subject: 'Desks', lines });
    const [a] = await assignments.mine(ctx.ria, 10);
    await db.query(sql`UPDATE sd_core.assignments SET record_id = ${other.id} WHERE id = ${a!.id}`);
    expect((await work(ctx.ria)).assignments).toEqual([]);
  });

  it('lists only the proposals the user may decide', async () => {
    const bot: Ctx = { ...ctx.bob, agent: true };
    await proposals.propose(bot, {
      object: 'supplier',
      operation: 'insert',
      values: { supplier_name: 'New Co' },
      reason: 'r',
    });
    expect((await work(ctx.bob)).proposals.map((p) => p.values)).toEqual([
      { supplier_name: 'New Co' },
    ]);
    // An approver reads suppliers and sees the proposal, but may not create one.
    expect(await proposals.list(ctx.ada)).toHaveLength(1);
    expect((await work(ctx.ada)).proposals).toEqual([]);
    expect((await work(bot)).proposals).toEqual([]);
    expect((await work(ctx.bob)).more).toBe(false);
  });
});
