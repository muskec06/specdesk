// SPDX-License-Identifier: AGPL-3.0-or-later
/** A role counts on the records its row rule covers, not on those another role opens (D-409). */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { createStandIns } from './stand-ins.js';
import { myApprovals } from './work.js';

const spec = loadSpec([
  { path: 'app.yaml', text: 'app: sites\nroles: [desk, writer, checker, boss]\n' },
  {
    path: 'objects/site.yaml',
    text: `object: site
fields:
  name: { type: text, required: true }
  writers: { type: table, fields: { user: { type: link, to: user } } }
  checkers: { type: table, fields: { user: { type: link, to: user } } }
permissions: { desk: all, writer: [read], checker: [read], boss: [read] }
`,
  },
  {
    path: 'objects/bill.yaml',
    text: `object: bill
fields:
  site: { type: link, to: site, required: true }
  total: int
  status: { type: select, readonly: true, options: [draft, sent, checked, paid] }
permissions:
  desk: all
  writer: { ops: [read, create, update], where: site.writers.user=$user }
  checker: { ops: [read, create], where: site.checkers.user=$user }
  boss: [read]
workflow:
  field: status
  transitions:
    send: { from: draft, to: sent, roles: [writer] }
    check: { from: sent, to: checked, roles: [checker] }
    pay: { from: checked, to: paid, roles: [checker, boss], approvals: each }
  amend: { from: [paid, checked], roles: [checker] }
`,
  },
  {
    path: 'objects/note.yaml',
    text: `object: note
fields:
  text: text
  status: { type: select, readonly: true, options: [open, done] }
permissions: { boss: [read], writer: { ops: [read, create, update], only: own } }
workflow: { field: status, transitions: { finish: { from: open, to: done, roles: [writer] } } }
`,
  },
]);

let db: Db;
let model: SpecModel;
let svc: RecordService;
const who: Record<string, Ctx> = {};
const site: Record<string, string> = {};
const as = (name: string): Ctx => who[name]!;

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  model = spec.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [name, ...roles] of [
    ['desk', 'desk'],
    ['wil', 'writer'],
    // Writes in the north and checks in the south.
    ['mix', 'writer', 'checker', 'boss'],
    ['chris', 'checker'],
    ['bea', 'boss', 'writer'],
  ] as [string, ...string[]][]) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, roles);
    who[name] = { tenantId: t.id, userId: u.id, roles };
  }
  svc = createRecordService(db, model);
  const rows = (...names: string[]) => names.map((n) => ({ user: as(n).userId }));
  for (const [name, writers, checkers] of [
    ['north', rows('wil', 'mix'), rows('chris')],
    ['south', rows('wil'), rows('mix')],
  ] as const)
    site[name] = (await svc.insert(as('desk'), 'site', { name, writers, checkers })).id;
}, 60_000);

const bill = async (at: string, ...steps: [string, string][]) => {
  let d = await svc.insert(as('wil'), 'bill', { site: site[at], total: 1 });
  for (const [n, step] of steps) d = await svc.transition(as(n), 'bill', d.id, step, d.version);
  return d;
};
const sent = (at: string) => bill(at, ['wil', 'send']);
const open = async (n: string, id: string) =>
  (await svc.transitions(as(n), 'bill', id)).filter((x) => x.allowed).map((x) => x.name);

it('whoever writes here and checks elsewhere does not check here', async () => {
  const north = await sent('north');
  const south = await sent('south');
  expect([await open('mix', north.id), await open('mix', south.id)]).toEqual([[], ['check']]);
  await expect(
    svc.transition(as('mix'), 'bill', north.id, 'check', undefined),
  ).rejects.toMatchObject({
    code: 'PE001',
    detail: "'check' on this record needs role checker",
  });
  expect((await svc.transition(as('mix'), 'bill', south.id, 'check', undefined))['status']).toBe(
    'checked',
  );
  expect((await svc.transition(as('chris'), 'bill', north.id, 'check', undefined))['status']).toBe(
    'checked',
  );
  // Code of the app has no roles.
  const more = await sent('north');
  const code: Ctx = { tenantId: as('mix').tenantId, userId: as('mix').userId! };
  expect((await svc.transition(code, 'bill', more.id, 'check', undefined))['status']).toBe(
    'checked',
  );
});

it('an approval is given with the roles somebody has on the record', async () => {
  const d = await bill('north', ['wil', 'send'], ['chris', 'check']);
  // In the north mix is no checker: theirs is the word of the boss alone.
  const first = await svc.transition(as('mix'), 'bill', d.id, 'pay', undefined);
  expect(first['_approvals']).toMatchObject({ have: 1, missing: ['checker'] });
  const waits = async (n: string) =>
    (await myApprovals(db, model, svc, as(n))).list.some((x) => x.record_id === d.id);
  expect([await waits('chris'), await waits('mix')]).toEqual([true, false]);
  expect((await svc.transition(as('chris'), 'bill', d.id, 'pay', undefined))['status']).toBe(
    'paid',
  );
});

it('so it is with corrections', async () => {
  const north = await bill('north', ['wil', 'send'], ['chris', 'check']);
  await expect(
    svc.amend(as('mix'), 'bill', north.id, north.version, { values: { total: 2 } }),
  ).rejects.toMatchObject({ code: 'PE001' });
  const south = await bill('south', ['wil', 'send'], ['mix', 'check']);
  expect((await svc.amend(as('mix'), 'bill', south.id, south.version))['status']).toBe('draft');
});

it('a stand-in has the roles of the person away where that person has them', async () => {
  const standIns = createStandIns(db, model);
  const today = new Date().toISOString().slice(0, 10);
  await standIns.set(as('mix'), { user: as('bea').userId!, from: today, to: today });
  const forMix = async (at: string) =>
    (await svc.transitions(as('bea'), 'bill', (await sent(at)).id)).some((x) => x.for?.length);
  expect([await forMix('north'), await forMix('south')]).toEqual([false, true]);
});

it('only: own is such a rule', async () => {
  const mine = await svc.insert(as('bea'), 'note', { text: 'a' });
  const other = await svc.insert(as('wil'), 'note', { text: 'b' });
  await expect(
    svc.transition(as('bea'), 'note', other.id, 'finish', undefined),
  ).rejects.toMatchObject({
    code: 'PE001',
  });
  expect((await svc.transition(as('bea'), 'note', mine.id, 'finish', undefined))['status']).toBe(
    'done',
  );
});
