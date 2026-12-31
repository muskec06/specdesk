// SPDX-License-Identifier: AGPL-3.0-or-later
/** A title says a field of the record it links to, to who may read it (faz-39/05). */
import {
  applyMigration,
  createInbox,
  createPlatform,
  createRecordService,
  readableNotices,
  testDb,
  toPhysical,
  type Ctx,
} from '@specdesk/core';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { inboxView } from '@specdesk/ui/node';
import { afterAll, beforeAll, expect, it } from 'vitest';

const spec = (
  title = '{buyer.city}, {buyer.level}: {buyer.credit}',
  closed = 'boss, clerk',
  link = '',
) =>
  loadSpec([
    {
      path: 'app.yaml',
      text: 'app: cars\nlanguages: [en, tr]\nroles: [seller, boss, clerk]\ncurrency: EUR\n',
    },
    {
      path: 'objects/buyer.yaml',
      text: `object: buyer
label: { en: Buyer, tr: Alıcı }
fields:
  city: { type: text, label: { en: City, tr: Şehir } }
  level:
    type: select
    label: { en: Level, tr: Düzey }
    options: [{ value: a, label: { en: Best, tr: En iyi } }]
  credit: { type: money, label: { en: Limit, tr: Sınır }, read: [seller, boss] }
  photo: { type: attachment, label: { en: Photo, tr: Foto } }
permissions: { seller: all, ${closed
        .split(', ')
        .map((r) => `${r}: { ops: [read] }`)
        .join(', ')} }
`,
    },
    {
      path: 'objects/car.yaml',
      text: `object: car
label: { en: Car, tr: Araba }
fields:
  buyer: { type: link, to: buyer, label: { en: Buyer, tr: Alıcı }${link} }
  owner: { type: link, to: user, label: { en: Owner, tr: Sahip } }
  status: { type: select, options: [stock, sold], default: stock, readonly: true, label: { en: Status, tr: Durum } }
permissions: { seller: all, boss: { ops: [read] }, clerk: { ops: [read] } }
workflow:
  field: status
  transitions:
    sell:
      from: stock
      to: sold
      roles: [seller]
      notify:
        - { to: boss, title: '${title}' }
        - { to: clerk, title: '${title}' }
`,
    },
  ]);
const lines = (title: string) =>
  spec(title)
    .diagnostics.filter((d) => d.code === 'WF009')
    .slice(0, 1)
    .map((d) => `${d.message} (${d.hint ?? ''})`)[0];

let db: Awaited<ReturnType<typeof testDb>>;
let model: SpecModel;
const who: Record<string, Ctx> = {};
let buyer = '';

beforeAll(async () => {
  const loaded = spec();
  expect(loaded.diagnostics.filter((d) => !d.code.startsWith('IN'))).toEqual([]);
  model = loaded.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const role of ['seller', 'boss', 'clerk']) {
    const u = await pf.createUser({ email: `${role}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    who[role] = { tenantId: t.id, userId: u.id, roles: [role] };
  }
  const records = createRecordService(db, model);
  const b = await records.insert(who['seller']!, 'buyer', {
    city: 'Izmir',
    level: 'a',
    credit: '1600',
  });
  buyer = b.id;
  const car = await records.insert(who['seller']!, 'car', { buyer });
  await records.transition(who['seller']!, 'car', car.id, 'sell', undefined);
});
afterAll(() => db.close());

const bell = async (name: string, lang: 'en' | 'tr' = 'en', m = model) => {
  const { tenantId, userId } = who[name]!;
  const rows = await createInbox(db).list({ tenantId, userId: userId! });
  const seen = await readableNotices(db, m, who[name]!, rows);
  return inboxView(m, seen, lang).items.map((i) => i.title);
};

it('says it in the words and with the rights of who reads', async () => {
  expect(await bell('boss')).toEqual(['Izmir, Best: €1,600.00']);
  expect(await bell('boss', 'tr')).toEqual(['Izmir, En iyi: €1.600,00']);
  // The amount is not for clerks.
  expect(await bell('clerk')).toEqual(['Izmir, Best: ']);
});

it('says nothing any more of a record that is closed to them by now', async () => {
  const later = spec(undefined, 'boss').model!;
  expect(await bell('clerk', 'en', later)).toEqual([', : ']);
  expect(await bell('boss', 'en', later)).toEqual(['Izmir, Best: €1,600.00']);
});

it('says nothing of a field that has gone from the app, whose rules nobody knows any more', async () => {
  const gone = structuredClone(model);
  const buyerDef = gone.objects.find((o) => o.name === 'buyer')!;
  buyerDef.fields = buyerDef.fields.filter((f) => f.name !== 'city');
  expect(await bell('clerk', 'en', gone)).toEqual([', Best: ']);
});

it('SD048: a link with read roles is not told by a field behind it either', () => {
  const closed = (title: string) =>
    spec(title, undefined, ', read: [seller]').diagnostics.filter((d) => d.code === 'SD048');
  expect(closed('{buyer.city}')[0]?.message).toBe("the notice shows 'buyer', which has read roles");
  expect(closed('{status}')).toEqual([]);
});

it('WF009: names what a title cannot say, with a way out', () => {
  expect(lines('{buyer.town}')).toMatch(/^'\{buyer\.town\}' is not a field a title can say \(/);
  expect(lines('{buyer.citi}')).toMatch(/\(did you mean 'city'\?\)$/);
  expect(lines('{buyer.photo}')).toMatch(/a single value of buyer/);
  expect(lines('{buyer.record_name}')).toMatch(/\{buyer\} says the title of the linked record/);
  expect(lines('{owner.email}')).toMatch(/\{owner\} says who it is/);
  expect(lines('{buyer.city.name}')).toMatch(/over one link/);
  expect(lines('{status.city}')).toMatch(/not a field a title can say/);
  expect(lines('{buyer} {buyer.city}')).toBeUndefined();
});
