// SPDX-License-Identifier: AGPL-3.0-or-later
/** Somebody who runs transitions for a person who is away (D-255). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createInbox } from '../notify/inbox.js';
import { createRecordService, type Ctx, type Doc, type RecordService } from './records.js';
import { createStandIns } from './stand-ins.js';
import { createTimeline } from './timeline.js';
import { myApprovals } from './work.js';

const buy = `object: buy
title_field: name
fields:
  name: { type: text, required: true }
  owner: { type: link, to: user }
  state: { type: select, options: [open, ok, sent], default: open, readonly: true }
permissions:
  clerk: [create, read]
  helper: [read]
  finance: [read, update]
  boss: [read, update]
workflow:
  field: state
  transitions:
    approve: { from: open, to: ok, roles: [finance, boss], approvals: 2 }
    send:
      from: open
      to: sent
      roles: [clerk, boss]
      notify: [{ to: boss, title: "Sent {name}" }]
`;
const secret = `object: secret
fields:
  name: { type: text, required: true }
  owner: { type: link, to: user }
  state: { type: select, options: [open, ok], default: open, readonly: true }
permissions:
  clerk: [create, read]
  helper: [read]
  boss: { ops: [read, update], where: owner=$user }
workflow:
  field: state
  transitions:
    approve: { from: open, to: ok, roles: [boss] }
`;

let db: Db;
let model: SpecModel;
let svc: RecordService;
let who: Record<string, Ctx>;
const id = (name: string) => who[name]!.userId!;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const away = (name: string, other: string, from = 0, to = 3) =>
  createStandIns(db, model).set(who[name]!, { user: id(other), from: day(from), to: day(to) });

beforeEach(async () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: buys\n' },
    { path: 'objects/buy.yaml', text: buy },
    { path: 'objects/secret.yaml', text: secret },
  ]);
  expect(r.diagnostics).toEqual([]);
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  who = {};
  for (const [name, roles] of [
    ['clerk', ['clerk']],
    ['fin', ['finance']],
    ['fin2', ['finance']],
    ['boss', ['boss']],
    ['helper', ['helper']],
  ] as [string, string[]][]) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, roles);
    who[name] = { tenantId: t.id, userId: u.id, roles };
  }
  svc = createRecordService(db, model);
}, 60_000);

const make = (object = 'buy'): Promise<Doc> => svc.insert(who['clerk']!, object, { name: 'A' });
const run = (name: string, d: Doc, behalf?: string, t = 'approve', object = 'buy') =>
  svc.transition(who[name]!, object, d.id, t, d.version, behalf ? { for: id(behalf) } : {});
const refused = (message: RegExp) =>
  expect.objectContaining({
    issues: [expect.objectContaining({ code: 'DV027', message: expect.stringMatching(message) })],
  }) as Error;

describe('stand-ins', () => {
  it('names one person for some days, and tells both', async () => {
    const s = createStandIns(db, model);
    const bad = (input: object) => expect(s.set(who['boss']!, input)).rejects.toThrow(/PL038/);
    await bad({ user: id('boss'), from: day(0), to: day(1) });
    await bad({ user: 'nobody@x.test', from: day(0), to: day(1) });
    await bad({ user: id('helper'), from: day(2), to: day(1) });
    await bad({ user: id('helper'), from: day(-3), to: day(-2) });
    await bad({ user: id('helper'), from: '2026-02-30', to: day(1) });
    await bad({ user: id('helper'), from: day(0), to: day(400) });
    await s.set(who['boss']!, { user: 'FIN@x.test', from: day(0), to: day(1) });
    const { mine } = await away('boss', 'helper');
    expect(mine).toMatchObject({ user: { email: 'helper@x.test' }, from: day(0), to: day(3) });
    expect((await s.get(who['fin']!)).for).toEqual([]);
    expect((await s.get(who['helper']!)).for).toMatchObject([{ user: { email: 'boss@x.test' } }]);
    expect(await s.end(who['boss']!)).toEqual({ mine: null, for: [] });
  });

  it('runs a transition with the rights of the person away, only on the days', async () => {
    const d = await make();
    await expect(run('helper', d)).rejects.toThrow(/PE001/);
    await expect(run('helper', d, 'boss', 'send')).rejects.toThrow(/PE001/);
    await away('boss', 'helper', 2, 3);
    await expect(run('helper', d, 'boss', 'send')).rejects.toThrow(/PE001/);
    await away('boss', 'helper');
    const steps = await svc.transitions(who['helper']!, 'buy', d.id);
    expect(steps.map((x) => [x.name, x.allowed, x.for?.map((p) => p.email)])).toEqual([
      ['approve', false, ['boss@x.test']],
      ['send', false, ['boss@x.test']],
    ]);
    expect(await run('helper', d, 'boss', 'send')).toMatchObject({ state: 'sent' });
    const { data } = await createTimeline(db, model).record(who['clerk']!, 'buy', d.id);
    expect(data[0]).toMatchObject({
      kind: 'transition',
      user: { email: 'helper@x.test' },
      behalf_of: { email: 'boss@x.test' },
    });
    expect((await svc.history(who['fin']!, 'buy', d.id))[0]).toMatchObject({
      user_id: id('helper'),
      behalf_of: id('boss'),
    });
  });

  it('ends with the membership of the person away', async () => {
    const d = await make();
    await away('boss', 'helper');
    await db.query(sql`UPDATE sd_core.memberships SET active = false
      WHERE user_id = ${id('boss')}`);
    await expect(run('helper', d, 'boss', 'send')).rejects.toThrow(/PE001/);
  });

  it('gives no more than the person away may do', async () => {
    const d = await make('secret');
    await away('boss', 'helper');
    await expect(run('helper', d, 'boss', 'approve', 'secret')).rejects.toThrow(/PE001/);
    expect((await svc.transitions(who['helper']!, 'secret', d.id))[0]!.for).toBeUndefined();
  });

  it('counts a person once, whoever acts for them', async () => {
    await away('fin2', 'fin');
    await away('boss', 'fin');
    // Approved for somebody away: neither of the two again, nor the same person for a third.
    let d = await make();
    expect(await run('fin', d, 'fin2')).toMatchObject({
      _approvals: {
        have: 1,
        given: [{ user: { email: 'fin@x.test' }, for: { email: 'fin2@x.test' } }],
      },
    });
    await expect(run('fin', d)).rejects.toThrow(refused(/you approved/));
    await expect(run('fin', d, 'boss')).rejects.toThrow(refused(/you approved/));
    await expect(run('fin2', d)).rejects.toThrow(refused(/you approved/));
    expect(await run('boss', d)).toMatchObject({ state: 'ok' });
    // Approved oneself: not again through a stand-in.
    d = await make();
    await run('boss', d);
    await expect(run('fin', d, 'boss')).rejects.toThrow(refused(/that person's approval/));
    expect(await run('fin', d, 'fin2')).toMatchObject({ state: 'ok' });
  });

  it('lists what waits for approval, and tells stand-ins of notices', async () => {
    const d = await make();
    const list = async (name: string) =>
      (await myApprovals(db, model, svc, who[name]!)).list.map((x) => [
        x.title,
        x.transition,
        x.for?.map((p) => p.email),
      ]);
    expect(await list('fin')).toEqual([['A', 'approve', undefined]]);
    expect(await list('helper')).toEqual([]);
    await away('boss', 'helper');
    expect(await list('helper')).toEqual([['A', 'approve', ['boss@x.test']]]);
    await run('fin', d);
    expect(await list('fin')).toEqual([]);
    expect(await list('clerk')).toEqual([]);
    const sent = await make();
    await run('clerk', sent, undefined, 'send');
    const inbox = await createInbox(db).list(who['helper']!);
    expect(inbox).toMatchObject([{ title: 'Sent A' }]);
  });
});
