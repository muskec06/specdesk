// SPDX-License-Identifier: AGPL-3.0-or-later
/** Fields that count or sum linked records stay right, whatever happens to those (D-279). */
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import { sql } from '../db/sql.js';
import type { HookContext, HookDoc } from '../hooks/index.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/index.js';
import { createRecordService, type Ctx, type Doc, type RecordService } from './records.js';
import { purgeBatch } from './trash.js';
import type { ValidationError } from './validate.js';

const SESSION = (counts: string) => `object: session
title_field: name
fields:
  name: text
  seats: { type: int, default: 2 }
${counts}permissions: { office: all, desk: { ops: [read], where: name=Mine } }
`;
const COUNTS = `  taken: { type: int, count: booking, via: session, where: 'status[in]=confirmed,attended' }
  left: { type: int, computed: seats - taken, min: 0 }
  asked: { type: int, count: booking, via: session }
  income: { type: money, sum: booking.price, via: session, where: status=confirmed }
  as_spare: { type: int, count: booking, via: spare }
`;
const spec = (counts = COUNTS) => {
  const { model, diagnostics } = loadSpec([
    { path: 'app.yaml', text: 'app: rl\ncurrency: EUR\nroles: [office, desk]\n' },
    { path: 'objects/session.yaml', text: SESSION(counts) },
    {
      path: 'objects/booking.yaml',
      text: `object: booking
naming: B-{####}
fields:
  session: { type: link, to: session, required: true }
  spare: { type: link, to: session }
  who: text
  price: { type: money, default: 10 }
  status: { type: select, options: [asked, confirmed, attended, cancelled], default: asked, readonly: true }
permissions: { office: all, desk: all }
workflow:
  field: status
  transitions:
    confirm: { from: asked, to: confirmed, roles: [office, desk] }
    attend: { from: confirmed, to: attended, roles: [office] }
    cancel: { from: [asked, confirmed], to: cancelled, roles: [office] }
  amend: { from: [confirmed], roles: [office] }
`,
    },
  ]);
  expect(diagnostics).toEqual([]);
  return model!;
};

const model = spec();
let db: Db;
let svc: RecordService;
let ctx: Ctx;
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  const user = await pf.createUser({ email: 'o@x.test' });
  await pf.addMember(tenantId, user.id, ['office']);
  ctx = { tenantId, userId: user.id, roles: ['office'] };
  svc = createRecordService(db, model);
});
afterAll(() => db.close());

const session = (values: Record<string, unknown> = {}) =>
  svc.insert(ctx, 'session', { name: 'S', ...values });
const book = (s: Doc, more: Record<string, unknown> = {}) =>
  svc.insert(ctx, 'booking', { session: s.id, ...more });
const go = (d: Doc, name: string) => svc.transition(ctx, 'booking', d.id, name, undefined);
const at = async (s: Doc) => {
  const d = (await svc.get(ctx, 'session', s.id))!;
  return [d['taken'], d['left'], d['asked'], Number(d['income'])];
};
const issue = (p: Promise<unknown>) =>
  p.then(
    () => 'saved',
    (e: ValidationError) => `${e.issues[0]!.target} ${e.issues[0]!.code} ${e.issues[0]!.message}`,
  );

describe('counts and sums of linked records (faz-28/02b)', () => {
  it('starts at nothing and follows new records, changes and transitions', async () => {
    const s = await session();
    expect([s['taken'], s['left'], Number(s['income'])]).toEqual([0, 2, 0]);
    const b = await book(s, { price: 7.5 });
    expect(await at(s)).toEqual([0, 2, 1, 0]);
    const c = await go(b, 'confirm');
    expect(await at(s)).toEqual([1, 1, 1, 7.5]);
    await svc.update(ctx, 'booking', b.id, { price: 9.25, version: c.version });
    expect(await at(s)).toEqual([1, 1, 1, 9.25]);
    await go(b, 'cancel');
    expect(await at(s)).toEqual([0, 2, 1, 0]);
  });

  it('follows a link that moves, a delete, a restore and a removal for good', async () => {
    const [s, other] = [await session(), await session()];
    const b = await go(await book(s, { spare: other.id }), 'confirm');
    expect((await svc.get(ctx, 'session', other.id))!['as_spare']).toBe(1);
    const moved = await svc.update(ctx, 'booking', b.id, { session: other.id, version: b.version });
    expect([await at(s), await at(other)]).toEqual([
      [0, 2, 0, 0],
      [1, 1, 1, 10],
    ]);
    await svc.remove(ctx, 'booking', b.id, moved.version);
    expect(await at(other)).toEqual([0, 2, 0, 0]);
    await svc.restore(ctx, 'booking', b.id);
    expect(await at(other)).toEqual([1, 1, 1, 10]);
    await purgeBatch(db, model, 'booking', () => Promise.resolve(sql`d.id = ${b.id}`));
    expect(await at(other)).toEqual([0, 2, 0, 0]);
  });

  it('counts a corrected record once', async () => {
    const s = await session();
    const b = await go(await book(s), 'confirm');
    const next = await svc.amend(ctx, 'booking', b.id, b.version, { values: { price: 12 } });
    expect(await at(s)).toEqual([0, 2, 1, 0]);
    await svc.remove(ctx, 'booking', next.id, next.version);
    expect(await at(s)).toEqual([1, 1, 1, 10]);
    await svc.restore(ctx, 'booking', next.id);
    await go(next, 'confirm');
    expect(await at(s)).toEqual([1, 1, 1, 12]);
  });

  it('refuses the record that is too many, and changes nothing', async () => {
    const s = await session({ seats: 1 });
    const [a, b] = [await book(s), await book(s)];
    await go(a, 'confirm');
    expect(await issue(go(b, 'confirm'))).toBe(
      `booking.session DV028 S does not allow it: 'left' must be at least 0, not -1 (now 0)`,
    );
    expect((await svc.get(ctx, 'booking', b.id))!['status']).toBe('asked');
    expect(await at(s)).toEqual([1, 0, 2, 10]);
  });

  it('names no record the person may not read', async () => {
    const s = await session({ seats: 1 });
    const [a, b] = [await book(s), await book(s)];
    await go(a, 'confirm');
    const narrow: Ctx = { ...ctx, roles: ['desk'] };
    const no = svc.transition(narrow, 'booking', b.id, 'confirm', undefined);
    expect(await issue(no)).toBe('booking.session DV028 a linked record does not allow it');
  });

  it('gives the last seat to one of those who take it at once', async () => {
    const s = await session({ seats: 1 });
    const all = [];
    for (let i = 0; i < 5; i++) all.push(await book(s));
    const done = await Promise.all(all.map((b) => issue(go(b, 'confirm'))));
    expect(done.filter((x) => x === 'saved')).toHaveLength(1);
    expect(done.filter((x) => x.includes('DV028'))).toHaveLength(4);
    expect(await at(s)).toEqual([1, 0, 5, 10]);
  });

  it('leaves the version alone, and a save beside it keeps the formulas right', async () => {
    const s = await session({ seats: 5 });
    const list = [];
    for (let i = 0; i < 4; i++) list.push(await book(s));
    await Promise.all([
      ...list.map((b) => go(b, 'confirm')),
      svc.update(ctx, 'session', s.id, { seats: 9, version: s.version }),
    ]);
    expect(await at(s)).toEqual([4, 5, 4, 40]);
    const now = (await svc.get(ctx, 'session', s.id))!;
    expect(now.version).toBe(s.version + 1);
    await expect(
      svc.update(ctx, 'session', s.id, { seats: 3, version: now.version }),
    ).rejects.toThrow(/left/);
  });

  it('nobody types a count; lists filter and sort by it', async () => {
    expect(await issue(session({ taken: 3 }))).toBe("session.taken DV009 'taken' is readonly");
    const full = await svc.list(ctx, 'session', {
      where: [{ field: 'taken', op: 'gte', value: '4' }],
    });
    expect(full.rows.map((r) => r['taken'])).toEqual([4]);
  });

  it('keeps what a hook does before the save of the counting record', async () => {
    const hooked = createRecordService(db, model, {
      hooks: new Map([
        [
          'session',
          {
            before_save: [
              {
                name: 'fill',
                fn: async (c: HookContext, doc: HookDoc, prev?: HookDoc) => {
                  if (prev && doc['name'] === 'fill')
                    await c.records.insert('booking', { session: doc['id'] as string });
                },
              },
            ],
          },
        ],
      ]) as never,
    });
    const s = await session();
    const saved = await hooked.update(ctx, 'session', s.id, { name: 'fill', version: s.version });
    expect(saved['asked']).toBe(1);
  });

  it('fills the counts of records that were there before, and tells who breaks a limit', async () => {
    const old = await testDb();
    const plain = spec('');
    await applyMigration(old, toPhysical(plain), { model: plain });
    const tenantId = (await createPlatform(old).createTenant('T')).id;
    const c = { tenantId };
    const before = createRecordService(old, plain);
    const s = await before.insert(c, 'session', { name: 'Old', seats: 1 });
    const make = async () => {
      const b = await before.insert(c, 'booking', { session: s.id });
      return before.transition(c, 'booking', b.id, 'confirm', undefined);
    };
    await make();
    const second = await make();
    await expect(applyMigration(old, toPhysical(model), { model })).rejects.toThrow(
      /'left' must be at least 0/,
    );
    await before.remove(c, 'booking', second.id, second.version);
    await applyMigration(old, toPhysical(model), { model });
    const now = (await createRecordService(old, model).get(c, 'session', s.id))!;
    expect([now['taken'], now['left'], Number(now['income'])]).toEqual([1, 0, 10]);
    await old.close();
  });
});
