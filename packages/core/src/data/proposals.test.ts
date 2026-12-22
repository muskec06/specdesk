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
import { createNotifier } from '../notify/notify.js';
import { createComments } from './comments.js';
import { createProposals, type Proposals } from './proposals.js';
import { createRecordService, type Ctx } from './records.js';
import { createTimeline } from './timeline.js';

let db: Db;
let model: SpecModel;
let p: Proposals;
const ctx: Record<'bot' | 'bob' | 'ada' | 'ria', Ctx> = {
  bot: { tenantId: '', roles: ['buyer'], agent: true },
  bob: { tenantId: '', roles: ['buyer'] },
  ada: { tenantId: '', roles: ['approver'] },
  ria: { tenantId: '', roles: ['requester'] },
};
let supplier = '';

const err = (f: () => Promise<unknown>) =>
  f().then(
    () => 'no error',
    (e: Error) => e.message.split('\n')[0]!,
  );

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
  supplier = (
    await createRecordService(db, model).insert(ctx.bob, 'supplier', { supplier_name: 'Acme' })
  ).id;
  p = createProposals(db, model, {
    records: (tx) => createRecordService(tx, model),
    comments: (tx) => createComments(tx, model),
    notifier: createNotifier(),
  });
});
afterAll(() => db.close());

describe('proposals (faz-15/05a)', () => {
  it('an agent reads but may not write; it proposes instead', async () => {
    const svc = createRecordService(db, model);
    expect((await svc.get(ctx.bot, 'supplier', supplier))?.['supplier_name']).toBe('Acme');
    expect(await err(() => svc.insert(ctx.bot, 'supplier', { supplier_name: 'X' }))).toBe(
      'supplier PE003 an agent key may not create supplier',
    );
    const a = await p.propose(ctx.bot, {
      object: 'supplier',
      operation: 'insert',
      values: { supplier_name: 'Bolt Co' },
      reason: 'seen on three invoices',
    });
    expect(a).toMatchObject({
      operation: 'insert',
      record_id: null,
      status: 'open',
      proposed_by: { email: 'bot@x.test' },
    });
    expect((await svc.list(ctx.bob, 'supplier', {})).total).toBe(1);
    expect((await p.list(ctx.ada)).map((x) => x.id)).toEqual([a.id]);
    // checks before storing
    expect(
      await err(() => p.propose(ctx.bot, { object: 'supplier', operation: 'insert', reason: ' ' })),
    ).toBe('proposal.reason PL008 reason must be 1–1000 characters');
    expect(
      await err(() =>
        p.propose(ctx.bot, {
          object: 'supplier',
          operation: 'update',
          id: supplier,
          values: { x: 1 },
          reason: 'r',
        }),
      ),
    ).toBe('proposal.version PL008 update needs the version the change was made against');
    expect(
      await err(() =>
        p.propose(ctx.bot, { object: 'supplier', operation: 'comment', id: supplier, reason: 'r' }),
      ),
    ).toMatch(/PL008 a comment needs body/);
  });

  it('approve applies as the approver, with permissions, and marks the audit', async () => {
    const [a] = await p.list(ctx.bob, { object: 'supplier' });
    // an approver role may not create suppliers: the write's own check refuses
    expect(await err(() => p.approve(ctx.ada, a!.id))).toMatch(/^supplier PE001/);
    expect(await err(() => p.approve(ctx.bot, a!.id))).toMatch(/PE003/);
    const r = await p.approve(ctx.bob, a!.id);
    expect(r.record?.['supplier_name']).toBe('Bolt Co');
    expect(r.proposal).toMatchObject({
      status: 'approved',
      decided_by: { email: 'bob@x.test' },
      result_id: r.record!.id,
    });
    const [audit] = await db.query<{ user_id: string; proposal_id: string }>(
      sql`SELECT user_id, proposal_id FROM sd_core.audit WHERE record_id = ${r.record!.id}`,
    );
    expect(audit).toEqual({ user_id: ctx.bob.userId, proposal_id: a!.id });
    expect(await err(() => p.approve(ctx.bob, a!.id))).toBe(
      `proposal PL025 proposal ${a!.id} is already approved`,
    );
    expect((await p.list(ctx.bob, { id: r.record!.id, status: 'all' })).map((x) => x.id)).toEqual([
      a!.id,
    ]);
  });

  it('refuses a stale update and applies comments and transitions', async () => {
    const svc = createRecordService(db, model);
    const doc = (await svc.get(ctx.bob, 'supplier', supplier))!;
    const upd = await p.propose(ctx.bot, {
      object: 'supplier',
      operation: 'update',
      id: supplier,
      version: doc.version,
      values: { tax_id: 'TX-1' },
      reason: 'from the letterhead',
    });
    const fresh = await p.propose(ctx.bot, {
      object: 'supplier',
      operation: 'comment',
      id: supplier,
      values: { body: 'Tax id looks wrong' },
      reason: 'flag it',
    });
    await svc.update(ctx.bob, 'supplier', supplier, {
      phone: '+90 212 555 0101',
      version: doc.version,
    });
    expect(await err(() => p.approve(ctx.bob, upd.id))).toMatch(
      /^proposal PL026 supplier .* changed after/,
    );
    expect((await p.get(ctx.bob, upd.id)).status).toBe('open');
    const c = await p.approve(ctx.bob, fresh.id);
    expect(c.comment).toMatchObject({
      body: 'Tax id looks wrong',
      author: { email: 'bob@x.test' },
    });

    const item = await svc.insert(ctx.bob, 'item', { item_code: 'P-1', item_name: 'Pen' });
    const req = await svc.insert(ctx.ria, 'purchase_request', {
      subject: 'Pens',
      needed_by: '2027-01-01',
      lines: [{ item: item.id, qty: 1 }],
    });
    expect(
      await err(() =>
        p.propose(ctx.bot, {
          object: 'purchase_request',
          operation: 'transition',
          id: req.id,
          transition: 'nope',
          reason: 'r',
        }),
      ),
    ).toMatch(/no transition 'nope' on purchase_request \(submit, approve/);
    const t = await p.propose(ctx.bot, {
      object: 'purchase_request',
      operation: 'transition',
      id: req.id,
      transition: 'submit',
      values: { subject: 'Blue pens' },
      reason: 'ready',
    });
    expect(t.base_version).toBe(req.version);
    // only the requester role may submit
    expect(await err(() => p.approve(ctx.bob, t.id))).toMatch(/PE001|WF/);
    expect((await p.approve(ctx.ria, t.id)).record).toMatchObject({
      status: 'submitted',
      subject: 'Blue pens',
    });
  });

  it('reject keeps the proposal with a note; only someone who could make the change', async () => {
    const a = await p.propose(ctx.bot, {
      object: 'supplier',
      operation: 'insert',
      values: { supplier_name: 'Dup' },
      reason: 'maybe',
    });
    expect(await err(() => p.reject(ctx.ada, a.id, 'no'))).toMatch(/^supplier PE001/);
    expect(await err(() => p.reject(ctx.bot, a.id))).toMatch(/PE001/);
    const r = await p.reject(ctx.bob, a.id, 'a duplicate of Acme');
    expect(r).toMatchObject({ status: 'rejected', note: 'a duplicate of Acme' });
    expect((await p.list(ctx.bob)).some((x) => x.id === a.id)).toBe(false);
    expect((await p.list(ctx.bob, { status: 'rejected' })).map((x) => x.id)).toEqual([a.id]);
    expect(await err(() => p.get(ctx.bob, 'nope'))).toBe('proposal PL024 proposal nope not found');
  });

  it('shows proposals on the timeline of the record (faz-15/05b)', async () => {
    const t = await createTimeline(db, model).record(ctx.ada, 'supplier', supplier);
    const kinds = t.data.map((e) => `${e.kind} ${e.proposal?.operation ?? ''}`.trim());
    expect(kinds).toEqual(
      expect.arrayContaining([
        'proposed update',
        'proposed comment',
        'proposal_approved comment',
        'comment',
      ]),
    );
    const upd = t.data.find((e) => e.kind === 'proposed' && e.proposal?.operation === 'update');
    expect(upd).toMatchObject({
      user: { email: 'bot@x.test' },
      proposal: { status: 'open', values: { tax_id: 'TX-1' }, reason: 'from the letterhead' },
    });
    // an approved insert shows on the record it made
    const made = (await p.list(ctx.bob, { status: 'approved', object: 'supplier' })).find(
      (x) => x.operation === 'insert',
    );
    const made2 = await createTimeline(db, model).record(ctx.bob, 'supplier', made!.result_id!);
    expect(made2.data.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['proposed', 'proposal_approved', 'create']),
    );
    const live = await db.query<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM sd_core.proposals`,
    );
    expect(live[0]!.n).toBeGreaterThan(0);
  });

  it('tells the people who may decide, once per proposal (faz-16/04a)', async () => {
    const notices = async (c: Ctx) =>
      (
        await db.query<{ title: string; link: string }>(
          sql`SELECT title, link FROM sd_core.notifications WHERE user_id = ${c.userId}
            AND title LIKE '%proposes%' ORDER BY created_at, id`,
        )
      ).map((r) => `${r.title} ${r.link}`);
    const before = (await notices(ctx.bob)).length;
    await p.propose(ctx.bot, {
      object: 'supplier',
      operation: 'comment',
      id: supplier,
      values: { body: 'check the address' },
      reason: 'invoice address differs',
    });
    const bob = await notices(ctx.bob);
    expect(bob.length).toBe(before + 1);
    expect(bob.at(-1)).toBe('BOT proposes a comment on Acme /_proposals');
    // Anyone who reads the record may add the comment.
    expect((await notices(ctx.ria)).at(-1)).toBe('BOT proposes a comment on Acme /_proposals');
    // A person proposing is not told about their own proposal.
    const n = (await notices(ctx.bob)).length;
    await p.propose(ctx.bob, {
      object: 'supplier',
      operation: 'insert',
      values: { supplier_name: 'Own Co' },
      reason: 'mine',
    });
    expect((await notices(ctx.bob)).length).toBe(n);
    // Another buyer may create it; a requester or approver may not.
    expect(await notices(ctx.bot)).toContain('BOB proposes a new supplier /_proposals');
    expect(await notices(ctx.ria)).not.toContain('BOB proposes a new supplier /_proposals');
    expect(await notices(ctx.ada)).not.toContain('BOB proposes a new supplier /_proposals');
  });

  it('refuses values that can never be applied, naming the fields (faz-17/01)', async () => {
    const before = (await p.list(ctx.bob, { status: 'all', limit: 200 })).length;
    const propose = (object: string, values: Record<string, unknown>, id?: string) =>
      p
        .propose(ctx.bot, {
          object,
          operation: id ? 'update' : 'insert',
          ...(id ? { id, version: 1 } : {}),
          values,
          reason: 'r',
        })
        .then(
          () => 'ok',
          (e: Error & { hint?: string }) => `${e.message}${e.hint ? ` | ${e.hint}` : ''}`,
        );
    expect(await propose('supplier', { taxid: 'TX-1' }, supplier)).toBe(
      "supplier.taxid DA002 unknown field 'taxid' | did you mean 'tax_id'? fields: supplier_name, tax_id, email, phone, website, address, payment_terms_days, active",
    );
    expect(await propose('supplier', { email: 'x', payment_terms_days: 'soon' }, supplier)).toBe(
      "supplier.email DV007 'email' is not a valid email\nsupplier.payment_terms_days DV002 'payment_terms_days' must be a number, got string",
    );
    expect(await propose('supplier', { tax_id: 'TX-5' })).toBe(
      "supplier.supplier_name DV001 'supplier_name' is required",
    );
    expect(await propose('item', { last_price: 5 }, supplier)).toMatch(/DA003/); // not an item
    const order = { supplier: 'Acme', order_date: '2027-01-01' };
    expect(await propose('purchase_order', { ...order, lines: [{ itm: 'X' }] })).toMatch(
      /^purchase_order\.lines\[0\]\.itm DA002 .*did you mean 'item'\?/,
    );
    expect(await propose('purchase_order', { ...order, status: 'approved', lines: [] })).toMatch(
      /purchase_order\.status DV014/,
    );
    expect(await propose('purchase_request', { subject: 'S', estimated_total: 5 })).toMatch(
      /estimated_total DV009/,
    );
    expect((await p.list(ctx.bob, { status: 'all', limit: 200 })).length).toBe(before);
    // A link by key is looked up on approval: it may name a record proposed just before.
    expect(await propose('item', { item_code: 'I', item_name: 'I', default_supplier: 'New' })).toBe(
      'ok',
    );
  });
});
