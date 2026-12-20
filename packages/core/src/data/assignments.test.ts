// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createJobRunner } from '../jobs/runner.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import {
  REMINDER_JOB,
  assignmentReminders,
  createAssignments,
  remindOverdue,
} from './assignments.js';
import { parseQuery } from './query.js';
import { createRecordService, type Ctx } from './records.js';

let db: Db;
let model: SpecModel;
const ctx: Record<'bob' | 'ada' | 'ria' | 'rex', Ctx> = {
  bob: { tenantId: '', roles: ['buyer'] },
  ada: { tenantId: '', roles: ['approver'] },
  ria: { tenantId: '', roles: ['requester'] },
  rex: { tenantId: '', roles: ['requester'] },
};
let supplier = '';
let other = '';
let request = '';

const inbox = async (who: keyof typeof ctx) =>
  (
    await db.query<{ title: string }>(
      sql`SELECT title FROM sd_core.notifications WHERE user_id = ${ctx[who].userId!}
        ORDER BY created_at`,
    )
  ).map((r) => r.title);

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
  supplier = (await svc.insert(ctx.bob, 'supplier', { supplier_name: 'Acme' })).id as string;
  other = (await svc.insert(ctx.bob, 'supplier', { supplier_name: 'Bolt Co' })).id as string;
  const item = await svc.insert(ctx.bob, 'item', { item_code: 'B-1', item_name: 'Bolt' });
  request = (
    await svc.insert(ctx.ria, 'purchase_request', {
      subject: 'Bolts',
      lines: [{ item: item.id, qty: 1 }],
    })
  ).id as string;
});
afterAll(() => db.close());

const mine = async (who: keyof typeof ctx, object = 'supplier') => {
  const q = parseQuery(
    model.objects.find((o) => o.name === object)!,
    new URLSearchParams('_assigned=me'),
  );
  if (Array.isArray(q)) throw new Error('bad query');
  const r = await createRecordService(db, model).list(ctx[who], object, q);
  return r.rows.map((x) => x['supplier_name'] ?? x['subject']);
};

describe('assignments (faz-15/02a)', () => {
  it('assigns with a due date, notifies and filters by _assigned=me', async () => {
    const a = createAssignments(db, model);
    const x = await a.assign(ctx.bob, 'supplier', supplier, {
      user: 'ADA@x.test',
      due_date: '2026-12-24',
    });
    expect(x).toMatchObject({
      user: { email: 'ada@x.test', name: 'ADA' },
      due_date: '2026-12-24',
      done_at: null,
      mine: false,
    });
    expect(await inbox('ada')).toEqual(['BOB assigned Acme to you (due 2026-12-24)']);
    expect((await a.list(ctx.ada, 'supplier', supplier))[0]!.mine).toBe(true);
    expect(await mine('ada')).toEqual(['Acme']);
    expect(await mine('bob')).toEqual([]);
    const bad = parseQuery(model.objects[0]!, new URLSearchParams('_assigned=you'));
    expect(Array.isArray(bad) && bad[0]!.code).toBe('QL004');
  });

  it('follows the record permissions', async () => {
    const a = createAssignments(db, model);
    // Approvers only read suppliers: they may not assign.
    await expect(a.assign(ctx.ada, 'supplier', other, { user: 'bob@x.test' })).rejects.toThrow(
      /PL022/,
    );
    // rex may not read ria's request.
    await expect(
      a.assign(ctx.bob, 'purchase_request', request, { user: 'rex@x.test' }),
    ).rejects.toThrow(/PL019 rex@x\.test cannot read this purchase_request/);
    await expect(a.assign(ctx.bob, 'supplier', other, { user: 'nobody@x.test' })).rejects.toThrow(
      /PL019/,
    );
    await a.assign(ctx.bob, 'purchase_request', request, { user: ctx.ria.userId! });
    await expect(
      a.assign(ctx.bob, 'purchase_request', request, { user: 'ria@x.test' }),
    ).rejects.toThrow(/PL021/);
    await expect(
      a.assign(ctx.bob, 'supplier', other, { user: 'ada@x.test', due_date: '2026-02-30' }),
    ).rejects.toThrow(/PL008/);
    await expect(a.list(ctx.rex, 'purchase_request', request)).rejects.toThrow(/DA003/);
  });

  it('lets the assignee mark done, updaters change due dates and remove', async () => {
    const a = createAssignments(db, model);
    const x = await a.assign(ctx.bob, 'supplier', other, { user: 'ada@x.test' });
    await expect(
      a.update(ctx.ada, 'supplier', other, x.id, { due_date: '2027-01-05' }),
    ).rejects.toThrow(/PL022/);
    const due = await a.update(ctx.bob, 'supplier', other, x.id, { due_date: '2027-01-05' });
    expect(due.due_date).toBe('2027-01-05');
    const done = await a.update(ctx.ada, 'supplier', other, x.id, { done: true });
    expect(done.done_at).not.toBeNull();
    expect(await mine('ada')).toEqual(['Acme']);
    // A done assignment does not block a new one.
    const again = await a.assign(ctx.bob, 'supplier', other, { user: 'ada@x.test' });
    await expect(a.remove(ctx.ada, 'supplier', other, again.id)).rejects.toThrow(/PL022/);
    await a.remove(ctx.bob, 'supplier', other, again.id);
    expect((await a.list(ctx.bob, 'supplier', other)).map((y) => y.id)).toEqual([x.id]);
    await expect(a.remove(ctx.bob, 'supplier', other, 'nope')).rejects.toThrow(/PL020/);
  });

  it('reminds each overdue open assignment once, as a system job', async () => {
    const a = createAssignments(db, model);
    const late = await a.assign(ctx.bob, 'supplier', other, {
      user: 'bob@x.test',
      due_date: '2026-12-01',
    });
    const before = (await inbox('bob')).length;
    const now = new Date('2026-12-20T06:00:00Z');
    // Ada's Acme assignment is due 2026-12-24: not overdue yet.
    expect(await remindOverdue(db, model, now)).toBe(1);
    expect((await inbox('bob')).slice(before)).toEqual(['Overdue: Bolt Co (due 2026-12-01)']);
    expect(await remindOverdue(db, model, now)).toBe(0);
    // A new due date may be missed again.
    await a.update(ctx.bob, 'supplier', other, late.id, { due_date: '2026-12-10' });
    let clock = new Date('2026-12-20T05:00:00Z');
    const runner = createJobRunner({
      db,
      model,
      jobs: new Map(),
      system: [assignmentReminders(db, model)],
      clock: () => clock,
    });
    await runner.tick(); // registers the job, due at 06:00
    clock = new Date('2026-12-20T06:00:30Z');
    expect((await runner.tick()).filter((r) => r.job === REMINDER_JOB)).toMatchObject([
      { job: REMINDER_JOB, status: 'ok' },
    ]);
    expect((await inbox('bob')).at(-1)).toBe('Overdue: Bolt Co (due 2026-12-10)');
    // Done assignments are never reminded.
    await a.update(
      ctx.bob,
      'supplier',
      supplier,
      (await a.list(ctx.bob, 'supplier', supplier))[0]!.id,
      {
        done: true,
      },
    );
    expect(await remindOverdue(db, model, new Date('2027-01-01T06:00:00Z'))).toBe(0);
  });
});
