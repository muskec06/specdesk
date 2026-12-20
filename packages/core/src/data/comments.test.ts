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
import { createComments, mentionsIn } from './comments.js';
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
let request = '';

const inbox = async (who: keyof typeof ctx) =>
  (
    await db.query<{ title: string; link: string }>(
      sql`SELECT title, link FROM sd_core.notifications WHERE user_id = ${ctx[who].userId!}
        ORDER BY created_at`,
    )
  ).map((r) => `${r.title} ${r.link}`);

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
  await pf.createUser({ email: 'out@x.test' }); // not a member
  const svc = createRecordService(db, model);
  supplier = (await svc.insert(ctx.bob, 'supplier', { supplier_name: 'Acme' })).id as string;
  const item = await svc.insert(ctx.bob, 'item', { item_code: 'B-1', item_name: 'Bolt' });
  request = (
    await svc.insert(ctx.ria, 'purchase_request', {
      subject: 'Bolts',
      lines: [{ item: item.id, qty: 1 }],
    })
  ).id as string;
});
afterAll(() => db.close());

describe('comments (faz-15/01a)', () => {
  it('finds mentions', () => {
    expect(mentionsIn('@Ada@x.test and @bob@x.test, again @ada@x.test; mail a@b.c')).toEqual([
      'ada@x.test',
      'bob@x.test',
    ]);
  });

  it('adds a comment, notifies the mentioned member and lists it', async () => {
    const c = createComments(db, model);
    const added = await c.add(ctx.bob, 'supplier', supplier, '  Price list? @ada@x.test  ');
    expect(added).toMatchObject({
      body: 'Price list? @ada@x.test',
      mentions: ['ada@x.test'],
      author: { email: 'bob@x.test', name: 'BOB' },
      mine: true,
      edited_at: null,
    });
    expect(await inbox('ada')).toEqual([`BOB mentioned you on Acme /supplier/${supplier}`]);
    const seen = await c.list(ctx.ada, 'supplier', supplier);
    expect(seen.map((x) => [x.body, x.mine])).toEqual([['Price list? @ada@x.test', false]]);
  });

  it('refuses mentions of people who cannot read the record', async () => {
    const c = createComments(db, model);
    // rex is a requester too, but requesters read their own requests only.
    await expect(c.add(ctx.bob, 'purchase_request', request, 'see @rex@x.test')).rejects.toThrow(
      /PL017 @rex@x\.test cannot read this purchase_request/,
    );
    await expect(c.add(ctx.bob, 'supplier', supplier, 'hi @out@x.test')).rejects.toThrow(/PL017/);
    await expect(c.add(ctx.bob, 'supplier', supplier, 'hi @nobody@x.test')).rejects.toThrow(
      /PL017/,
    );
    const ok = await c.add(ctx.bob, 'purchase_request', request, 'ok @ria@x.test');
    expect(ok.mentions).toEqual(['ria@x.test']);
  });

  it('hides comments of records the caller cannot read', async () => {
    const c = createComments(db, model);
    await expect(c.list(ctx.rex, 'purchase_request', request)).rejects.toThrow(/DA003/);
    await expect(c.add(ctx.rex, 'purchase_request', request, 'hello')).rejects.toThrow(/DA003/);
    expect((await c.list(ctx.ria, 'purchase_request', request)).length).toBe(1);
  });

  it('lets the author edit and notifies only new mentions', async () => {
    const c = createComments(db, model);
    const x = await c.add(ctx.ada, 'supplier', supplier, 'draft @bob@x.test');
    await expect(c.edit(ctx.bob, 'supplier', supplier, x.id, 'mine now')).rejects.toThrow(/PL016/);
    const before = (await inbox('bob')).length;
    const e = await c.edit(ctx.ada, 'supplier', supplier, x.id, 'final @bob@x.test @ria@x.test');
    expect(e.edited_at).not.toBeNull();
    expect((await inbox('bob')).length).toBe(before);
    expect((await inbox('ria')).at(-1)).toBe(`ADA mentioned you on Acme /supplier/${supplier}`);
  });

  it('deletes: the author, or a role that may delete the record', async () => {
    const c = createComments(db, model);
    const x = await c.add(ctx.bob, 'supplier', supplier, 'to go');
    // approvers may not delete suppliers (nor may buyers), so only the author deletes here.
    await expect(c.remove(ctx.ada, 'supplier', supplier, x.id)).rejects.toThrow(/PL016/);
    await c.remove(ctx.bob, 'supplier', supplier, x.id);
    expect((await c.list(ctx.bob, 'supplier', supplier)).map((y) => y.id)).not.toContain(x.id);
    await expect(c.remove(ctx.bob, 'supplier', supplier, x.id)).rejects.toThrow(/PL015/);
  });

  it('validates the body and honours comments: false', async () => {
    const c = createComments(db, model);
    await expect(c.add(ctx.bob, 'supplier', supplier, '   ')).rejects.toThrow(/PL008/);
    await expect(c.add(ctx.bob, 'supplier', supplier, 'x'.repeat(5001))).rejects.toThrow(/PL008/);
    const off: SpecModel = {
      ...model,
      objects: model.objects.map((o) => (o.name === 'supplier' ? { ...o, comments: false } : o)),
    };
    await expect(createComments(db, off).list(ctx.bob, 'supplier', supplier)).rejects.toThrow(
      /PL018/,
    );
  });
});
