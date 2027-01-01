// SPDX-License-Identifier: AGPL-3.0-or-later
/** Row rules about the rows of a linked record: `where: tour.tour_guide.guide.user=$user` (faz-46/02). */
import { allows, loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { rowOf } from '../live/live.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { searchApp } from './search.js';

const WHERE = 'tour.tour_guide.guide.user=$user';
const load = (where = WHERE, guide = '{ type: link, to: guide }', ofGuides = '[read]') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: tours\nroles: [desk, guide]\n' },
    {
      path: 'objects/guide.yaml',
      text: `object: guide
fields:
  name: { type: text, required: true }
  user: { type: link, to: user }
permissions: { desk: all, guide: [read] }
`,
    },
    {
      path: 'objects/tour.yaml',
      text: `object: tour
fields:
  name: { type: text, required: true }
  helpers: { type: table, fields: { user: { type: link, to: user } } }
permissions:
  desk: all
  guide: { ops: [read], where: tour_guide.guide.user=$user }
`,
    },
    {
      path: 'objects/tour_guide.yaml',
      text: `object: tour_guide
fields:
  tour: { type: link, to: tour, belongs: true }
  guide: ${guide}
permissions: { desk: all, guide: ${ofGuides} }
`,
    },
    {
      path: 'objects/traveller.yaml',
      text: `object: traveller
fields:
  name: { type: text, required: true }
  tour: { type: link, to: tour }
  price: int
search: [name]
permissions:
  desk: all
  guide: { ops: [read, create, update], where: '${where}' }
`,
    },
    {
      path: 'objects/bag.yaml',
      text: `object: bag
fields:
  label: text
  traveller: { type: link, to: traveller }
permissions:
  desk: all
  guide: { ops: [read, create], where: traveller.tour.helpers.user=$user }
`,
    },
  ]);

let db: Db;
let model: SpecModel;
let svc: RecordService;
let desk: Ctx;
let ada: Ctx;
let ben: Ctx;
const id: Record<string, string> = {};

beforeAll(async () => {
  const r = load();
  expect(r.diagnostics).toEqual([]);
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const as = async (name: string, role: string): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    return { tenantId: t.id, userId: u.id, roles: [role] };
  };
  desk = await as('desk', 'desk');
  ada = await as('ada', 'guide');
  ben = await as('ben', 'guide');
  svc = createRecordService(db, model);
  const add = async (key: string, object: string, data: Record<string, unknown>) =>
    (id[key] = (await svc.insert(desk, object, data)).id);
  await add('ga', 'guide', { name: 'Ada', user: ada.userId });
  await add('gb', 'guide', { name: 'Ben', user: ben.userId });
  await add('alps', 'tour', { name: 'Alps', helpers: [{ user: ben.userId }] });
  await add('kars', 'tour', { name: 'Kars' });
  await add('a1', 'tour_guide', { tour: id['alps'], guide: id['ga'] });
  await add('k1', 'tour_guide', { tour: id['kars'], guide: id['ga'] });
  await add('k2', 'tour_guide', { tour: id['kars'], guide: id['gb'] });
  await add('mia', 'traveller', { name: 'Mia', tour: id['alps'], price: 5 });
  await add('tom', 'traveller', { name: 'Tom', tour: id['kars'], price: 7 });
  await add('none', 'traveller', { name: 'Nobody', price: 9 });
  await add('bag', 'bag', { label: 'red', traveller: id['mia'] });
  await add('loose', 'bag', { label: 'blue', traveller: id['tom'] });
}, 60_000);

const names = async (ctx: Ctx) =>
  (await svc.list(ctx, 'traveller', {})).rows.map((r) => r['name']).sort();
const sees = async (object: string, key: string, ctx: Ctx) => {
  const def = model.objects.find((o) => o.name === object)!;
  const doc = (await svc.get(desk, object, id[key]!))!;
  const { rows } = await rowOf(db, def, [doc]);
  return allows(def, [def.permissions['guide']!], rows![0]!, { userId: ctx.userId });
};

it('the guide of a tour sees its travellers, in lists, sums, search and links', async () => {
  expect(await names(ada)).toEqual(['Mia', 'Tom']);
  expect(await names(ben)).toEqual(['Tom']);
  expect(await svc.get(ben, 'traveller', id['mia']!)).toBeUndefined();
  const sum = async (ctx: Ctx) =>
    Number(
      (await svc.aggregate(ctx, 'traveller', { measures: [{ fn: 'sum', field: 'price' }] }))[0]!
        .values[0],
    );
  expect([await sum(ada), await sum(ben)]).toEqual([12, 7]);
  const found = async (ctx: Ctx) =>
    JSON.stringify(await searchApp(svc, model, ctx, 'Mia')).includes(id['mia']!);
  expect([await found(ada), await found(ben)]).toEqual([true, false]);
});

it('holds for what is written', async () => {
  const mine = await svc.insert(ben, 'traveller', { name: 'New', tour: id['kars'] });
  const out = { code: 'PE004' };
  await expect(svc.insert(ben, 'traveller', { name: 'X' })).rejects.toMatchObject(out);
  await expect(svc.insert(ben, 'traveller', { name: 'X', tour: id['alps'] })).rejects.toBeDefined();
  await expect(
    svc.update(ben, 'traveller', mine.id, { tour: null, version: mine.version }),
  ).rejects.toMatchObject(out);
  await svc.remove(desk, 'traveller', mine.id);
});

it('over two links into a table', async () => {
  const labels = async (ctx: Ctx) => (await svc.list(ctx, 'bag', {})).rows.map((r) => r['label']);
  expect([await labels(ada), await labels(ben)]).toEqual([[], ['red']]);
  expect([await sees('bag', 'bag', ben), await sees('bag', 'loose', ben)]).toEqual([true, false]);
  expect(await sees('bag', 'bag', ada)).toBe(false);
});

it('live events decide as the lists, also once the guide has left', async () => {
  const all = async () => [
    await sees('traveller', 'mia', ada),
    await sees('traveller', 'mia', ben),
    await sees('traveller', 'tom', ben),
    await sees('traveller', 'none', ada),
  ];
  expect(await all()).toEqual([true, false, true, false]);
  await svc.remove(desk, 'tour_guide', id['k2']!);
  expect(await names(ben)).toEqual([]);
  expect(await all()).toEqual([true, false, false, false]);
  await svc.restore(desk, 'tour_guide', id['k2']!);
  expect(await names(ben)).toEqual(['Tom']);
});

it('check says how far a rule goes, and repeats no word it refuses', () => {
  const said = (w: string, guide?: string) =>
    load(w, guide).diagnostics.map((d) => [d.code, d.message, d.hint]);
  expect(said('tour.tour_guide.guide.user.name=x')).toEqual([
    [
      'SD047',
      "'tour.tour_guide.guide.user.name' goes too far: 4 steps before its field, at most 3",
      'copy a value nearer with fetch, or give the record a link of its own',
    ],
  ]);
  expect(said('tour.helpers.tour_guide.guide=$user')[0]![1]).toBe(
    "'tour_guide' is not a link field",
  );
  expect(said('tour.name.user=$user')).toEqual([
    [
      'SD047',
      "'name' is not a link field of tour",
      'it is of type text: only links lead to other fields',
    ],
  ]);
  expect(said('tour.tour_gide.guide.user=$user')).toEqual([
    ['SD047', "'tour_gide' is not a link field of tour", "did you mean 'tour_guide'?"],
  ]);
  expect(said('tour.tour_guide.guid.user=$user')[0]![2]).toBe("did you mean 'guide'?");
  expect(said('tour.tour_guide.guide.user[ne]=$user')[0]![1]).toBe(
    "a rule about the rows of 'tour_guide' cannot use [ne]",
  );
  // Nobody lets themselves in by a row of their own.
  const own = (ops: string) =>
    load(WHERE, undefined, `{ ops: [${ops}], where: ${WHERE} }`).diagnostics.map((d) => d.message);
  expect(own('read, create')).toEqual([
    "the rule asks the 'tour_guide' records themselves: whoever may create one lets themselves in",
  ]);
  expect(own('read')).toEqual([]);
  // Who sees the rows would learn what the role may not read.
  expect(said(WHERE, '{ type: link, to: guide, read: [desk] }').map((d) => d[0])).toContain(
    'SD048',
  );
});
