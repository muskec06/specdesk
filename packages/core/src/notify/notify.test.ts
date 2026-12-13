// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createRecordService, type Ctx, type RecordService } from '../data/records.js';
import type { Hooks } from '../hooks/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { createInbox, type Inbox } from './inbox.js';
import { createNotifier, emailOutboxChannel, inAppChannel } from './notify.js';

const buyer: Ctx = { tenantId: '', roles: ['buyer'] };
const ada: Ctx = { tenantId: '', roles: ['approver'] };
const abe: Ctx = { tenantId: '', roles: ['approver'] };

let db: Db;
let svc: RecordService;
let inbox: Inbox;

beforeAll(async () => {
  const model = (
    await loadSpecDir(fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)))
  ).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('T');
  for (const [ctx, email] of [
    [buyer, 'bob@x.io'],
    [ada, 'ada@x.io'],
    [abe, 'abe@x.io'],
  ] as const) {
    const u = await pf.createUser({ email });
    await pf.addMember(tenant.id, u.id, ctx.roles!);
    ctx.tenantId = tenant.id;
    ctx.userId = u.id;
  }
  const hooks: Hooks = new Map([
    [
      'supplier',
      {
        after_save: [
          {
            name: 'tell',
            fn: (ctx, doc) =>
              ctx.notify({ role: 'approver' }, `new supplier ${String(doc['supplier_name'])}`),
          },
        ],
      },
    ],
  ]);
  svc = createRecordService(db, model, {
    hooks,
    notifier: createNotifier([inAppChannel, emailOutboxChannel]),
  });
  inbox = createInbox(db);
});
afterAll(() => db.close());

describe('notifications', () => {
  it('notifies per transition rule, never the actor, with title, link and outbox', async () => {
    const sup = await svc.insert(buyer, 'supplier', { supplier_name: 'Acme' });
    const item = await svc.insert(buyer, 'item', { item_code: 'B-1', item_name: 'Bolt' });
    const po = await svc.insert(buyer, 'purchase_order', {
      supplier: sup.id,
      lines: [{ item: item.id, qty: 2, price: '5' }],
    });
    await svc.transition(buyer, 'purchase_order', po.id, 'submit', 1);
    const [first] = await inbox.list(ada);
    expect(first).toMatchObject({
      object: 'purchase_order',
      record_id: po.id,
      title: `${po.record_name} (12.00) needs approval`,
      link: `/purchase_order/${po.id}`,
      read_at: null,
    });
    expect(await inbox.unread(abe)).toBe(2); // the supplier hook and the submit
    expect(await inbox.unread(buyer)).toBe(0);

    await svc.transition(ada, 'purchase_order', po.id, 'approve', 2);
    expect((await inbox.list(buyer)).map((n) => n.title)).toEqual([
      `${po.record_name} was approved`,
    ]);
    expect(await inbox.unread(ada)).toBe(2); // the approver acted: not notified of it

    const out = await db.query<{ recipient: string; subject: string }>(
      sql`SELECT recipient, subject FROM sd_core.outbox ORDER BY created_at, recipient`,
    );
    expect(out.map((r) => r.recipient)).toEqual([
      'abe@x.io',
      'ada@x.io',
      'abe@x.io',
      'ada@x.io',
      'bob@x.io',
    ]);
  });

  it('lists unread first and marks one or all read, only for their owner', async () => {
    const before = await inbox.list(abe);
    expect(before.every((n) => n.read_at === null)).toBe(true);
    await inbox.markRead(abe, before[1]!.id);
    const after = await inbox.list(abe);
    expect(after.map((n) => n.read_at === null)).toEqual([true, false]);
    expect(await inbox.list(abe, { unread: true })).toHaveLength(1);
    await expect(inbox.markRead(ada, before[0]!.id)).rejects.toThrow(/DA003|not found/);
    expect(await inbox.markAllRead(abe)).toBe(1);
    expect(await inbox.unread(abe)).toBe(0);
    await expect(inbox.unread({ tenantId: abe.tenantId })).rejects.toThrow(/need a user/);
  });
});
