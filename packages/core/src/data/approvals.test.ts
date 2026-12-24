// SPDX-License-Identifier: AGPL-3.0-or-later
/** Approval by several people (`approvals` of a transition, D-254). */
import { countApprovals, loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type Doc, type RecordService } from './records.js';
import { createTimeline } from './timeline.js';

const text = `object: buy
fields:
  name: { type: text, required: true }
  total: { type: int, default: 0 }
  signed_by: { type: link, to: user, readonly: true }
  state: { type: select, options: [open, ok, both, never], default: open, readonly: true }
permissions:
  clerk: all
  finance: [read, update]
  boss: [read, update]
workflow:
  field: state
  transitions:
    approve: { from: open, to: ok, roles: [finance, boss], approvals: { need: 2, if: total > 100 }, set: { signed_by: $user } }
    sign: { from: open, to: both, roles: [finance, boss], approvals: each }
    refuse: { from: open, to: never, roles: [finance, boss] }
`;
const load = (t: string) =>
  loadSpec([
    {
      path: 'app.yaml',
      text: 'app: buys\nwebhooks: { x: { url: "https://x.test", on: [buy.approval] } }\n',
    },
    { path: 'objects/buy.yaml', text: t },
  ]);

let db: Db;
let model: SpecModel;
let svc: RecordService;
const who: Record<string, Ctx> = {};

beforeAll(async () => {
  const r = load(text);
  expect(r.diagnostics).toEqual([]);
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const people: [string, string[]][] = [
    ['clerk', ['clerk']],
    ['fin', ['finance']],
    ['fin2', ['finance']],
    ['boss', ['boss']],
    ['both', ['finance', 'boss']],
  ];
  for (const [name, roles] of people) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, roles);
    who[name] = { tenantId: t.id, userId: u.id, roles };
  }
  svc = createRecordService(db, model);
}, 60_000);

const buy = (total: number): Promise<Doc> => svc.insert(who['clerk']!, 'buy', { name: 'A', total });
const run = (name: string, d: Doc, t = 'approve') =>
  svc.transition(who[name]!, 'buy', d.id, t, d.version);
const waits = (message: RegExp) =>
  expect.objectContaining({
    issues: [expect.objectContaining({ code: 'DV027', message: expect.stringMatching(message) })],
  }) as Error;
const option = async (name: string, d: Doc, t = 'approve') =>
  (await svc.transitions(who[name]!, 'buy', d.id)).find((x) => x.name === t)!;

describe('counting', () => {
  const each = (...given: string[][]) => countApprovals('each', ['a', 'b'], given);
  it('lets a person stand for one role, whichever helps', () => {
    expect(each()).toEqual({ need: 2, have: 0, missing: ['a', 'b'] });
    expect(each(['a', 'b'])).toMatchObject({ have: 1 });
    expect(each(['a', 'b'], ['a'])).toEqual({ need: 2, have: 2, missing: [] });
    expect(each(['a'], ['a'])).toEqual({ need: 2, have: 1, missing: ['b'] });
    expect(countApprovals(2, ['a'], [['a'], ['a'], ['a']])).toMatchObject({ have: 2 });
  });
});

it('needs two people above an amount, and one below', async () => {
  const small = await buy(100);
  expect(await run('fin', small)).toMatchObject({ state: 'ok' });
  const big = await buy(101);
  const first = await run('fin', big);
  expect(first).toMatchObject({
    state: 'open',
    version: big.version,
    signed_by: null,
    _approvals: { need: 2, have: 1, mine: true },
  });
  // The same person twice, also with other roles.
  await expect(run('fin', big)).rejects.toEqual(
    waits(/you approved 'approve'; it waits for 1 more/),
  );
  await expect(
    svc.transition({ ...who['fin']!, roles: ['boss'] }, 'buy', big.id, 'approve', big.version),
  ).rejects.toEqual(waits(/you approved/));
  await expect(run('clerk', big)).rejects.toMatchObject({ code: 'PE001' });
  expect(await option('fin', big)).toMatchObject({
    allowed: false,
    blockers: [{ code: 'DV027' }],
    approvals: { mine: true, given: [{ user: { email: 'fin@x.test' } }] },
  });
  expect(await option('boss', big)).toMatchObject({ allowed: true, approvals: { have: 1 } });
  expect((await option('clerk', big)).blockers.map((b) => b.code)).toEqual(['PE001']);
  expect(await run('fin2', big)).toMatchObject({ state: 'ok', signed_by: who['fin2']!.userId });
  const { data } = await createTimeline(db, model).record(who['clerk']!, 'buy', big.id, {});
  expect(data.map((e) => `${e.kind} ${e.transition ?? ''} ${e.user?.email}`)).toEqual([
    'transition approve fin2@x.test',
    'approval approve fin@x.test',
    'create  clerk@x.test',
  ]);
});

it('counts two people who approve at once', async () => {
  const d = await buy(500);
  const done = await Promise.all([run('fin', d), run('boss', d)]);
  expect(done.map((x) => x['state']).sort()).toEqual(['ok', 'open']);
  expect(await svc.get(who['clerk']!, 'buy', d.id)).toMatchObject({ state: 'ok' });
});

it('takes approvals back when the record changes', async () => {
  const d = await buy(500);
  await run('fin', d);
  const more = await svc.update(who['clerk']!, 'buy', d.id, { total: 900, version: d.version });
  expect(await option('fin', more)).toMatchObject({ allowed: true, approvals: { have: 0 } });
  await expect(run('boss', d)).rejects.toMatchObject({ code: 'DA004' });
  expect(await run('boss', more)).toMatchObject({ state: 'open' });
  expect(await run('fin', more)).toMatchObject({ state: 'ok' });
});

it('asks somebody of each role', async () => {
  const d = await buy(1);
  await run('fin', d, 'sign');
  await expect(run('fin2', d, 'sign')).rejects.toEqual(waits(/^'sign' waits for role boss$/));
  expect((await option('fin2', d, 'sign')).approvals).toMatchObject({ missing: ['boss'] });
  expect(await run('both', d, 'sign')).toMatchObject({ state: 'both' });
  // One with both roles stands for one of them; the other approval of the object stays apart.
  const e = await buy(500);
  await run('both', e);
  expect(await run('both', e, 'sign')).toMatchObject({ state: 'open' });
  expect(await run('fin2', e, 'sign')).toMatchObject({ state: 'both' });
});

it('stops nobody from the other transitions, nor code of the app', async () => {
  const d = await buy(500);
  await run('fin', d);
  expect(await run('fin', d, 'refuse')).toMatchObject({ state: 'never' });
  const { tenantId, userId } = who['clerk']!;
  const e = await buy(500);
  expect(
    await svc.transition({ tenantId, userId: userId! }, 'buy', e.id, 'approve', e.version),
  ).toMatchObject({ state: 'ok' });
});

it('checks the rule (WF011, EX codes)', () => {
  const r = load(
    text
      .replace('to: both, roles: [finance, boss]', 'to: both, roles: [boss]')
      .replace('if: total > 100', 'if: totl > 100'),
  );
  expect(r.diagnostics.map((d) => `${d.line} ${d.code}`)).toEqual(['14 EX002', '15 WF011']);
});
