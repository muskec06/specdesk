// SPDX-License-Identifier: AGPL-3.0-or-later
/** One notice, read by each in their own language (faz-38/05a). */
import {
  applyMigration,
  createInbox,
  createNotifier,
  createPlatform,
  createRecordService,
  emailChannel,
  inAppChannel,
  readableNotices,
  sendReminders,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Hooks,
} from '@specdesk/core';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { inboxView } from '@specdesk/ui/node';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { noticeWords } from './notice-words.js';

const files = (read = '') => [
  {
    path: 'app.yaml',
    text: 'app: cars\nlanguages: [en, tr]\ncurrency: EUR\nroles: [seller, boss, clerk]\n',
  },
  {
    path: 'objects/buyer.yaml',
    text: `object: buyer
label: { en: Buyer, tr: Alıcı }
title_field: called
fields: { called: { type: text, label: { en: Name, tr: Ad } } }
permissions: { seller: all, boss: all }
`,
  },
  {
    path: 'objects/car.yaml',
    text: `object: car
label: { en: Car, tr: Araba }
fields:
  plate: { type: text, label: { en: Plate, tr: Plaka } }
  total: { type: money, label: { en: Total, tr: Tutar }${read} }
  buyer: { type: link, to: buyer, label: { en: Buyer, tr: Alıcı } }
  leaves: { type: date, label: { en: Leaves, tr: Çıkış } }
  status:
    type: select
    label: { en: Status, tr: Durum }
    options:
      - { value: stock, label: { en: In stock, tr: Stokta } }
      - { value: sold, label: { en: Sold, tr: Satıldı } }
    default: stock
    readonly: true
permissions: { seller: all, boss: all, clerk: { ops: [read] } }
workflow:
  field: status
  transitions:
    sell:
      from: stock
      to: sold
      label: { en: Sell, tr: Sat }
      roles: [seller]
      notify:
        - to: boss
          title:
            en: '{plate} is {status}: {total} by {buyer}'
            tr: '{plate} {status}: {total}, alan {buyer}'
        - { to: clerk, title: { en: '{plate} for {buyer}.', tr: '{plate}, {buyer}.' } }
reminders:
  title:
    date: leaves
    before: 3
    notify: [{ to: boss, title: { en: '{plate} leaves on {leaves}', tr: '{plate} çıkıyor: {leaves}' } }]
`,
  },
];

let db: Awaited<ReturnType<typeof testDb>>;
let model: SpecModel;
const who: Record<string, Ctx> = {};
const hooks: Hooks = new Map([
  [
    'car',
    {
      transitions: {
        sell: {
          name: 'told',
          fn: (ctx) => ctx.notify({ role: 'boss' }, { en: 'Wash {it}', tr: 'Yıka {it}' }),
        },
      },
    },
  ],
]);

beforeAll(async () => {
  const loaded = loadSpec(files());
  expect(loaded.diagnostics).toEqual([]);
  model = loaded.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  for (const [name, role, lang] of [
    ['sam', 'seller', 'en'],
    ['ann', 'boss', 'en'],
    ['ali', 'boss', 'tr'],
    ['can', 'clerk', 'tr'],
  ] as const) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(t.id, u.id, [role]);
    await pf.setUserLang(u.id, lang);
    who[name] = { tenantId: t.id, userId: u.id, roles: [role] };
  }
  const notifier = createNotifier([inAppChannel, emailChannel(noticeWords(model))]);
  const records = createRecordService(db, model, { notifier, hooks });
  const sam = who['sam']!;
  const buyer = await records.insert(sam, 'buyer', { called: 'Acme' });
  const car = await records.insert(sam, 'car', {
    plate: '34 AB 1',
    total: '1600',
    buyer: buyer.id,
    leaves: '2026-10-07',
  });
  await records.transition(sam, 'car', car.id, 'sell', undefined);
  await sendReminders(db, model, new Date('2026-10-05T06:10:00Z'), notifier);
});
afterAll(() => db.close());

const bell = async (name: string, lang: 'en' | 'tr', m = model) => {
  const rows = await createInbox(db).list({
    tenantId: who[name]!.tenantId,
    userId: who[name]!.userId!,
  });
  const seen = await readableNotices(db, m, who[name]!, rows);
  return inboxView(m, seen, lang)
    .items.map((i) => i.title)
    .sort();
};

it('says the option, the amount, the date and the linked record as each reads them', async () => {
  expect(await bell('ann', 'en')).toEqual([
    '34 AB 1 is Sold: €1,600.00 by Acme',
    '34 AB 1 leaves on Oct 7, 2026',
    'Wash {it}',
  ]);
  // The same rows, whoever reads them in another language.
  const turkish = [
    '34 AB 1 Satıldı: €1.600,00, alan Acme',
    '34 AB 1 çıkıyor: 7 Eki 2026',
    'Yıka {it}',
  ];
  expect(await bell('ali', 'tr')).toEqual(turkish);
  expect(await bell('ann', 'tr')).toEqual(turkish);
});

it('sends the email in the same words, and tells the API the first language', async () => {
  const mails = await db.query<{ recipient: string; subject: string }>(
    sql`SELECT recipient, subject FROM sd_core.outbox WHERE subject LIKE '34%Sat%' OR subject LIKE '%Sold%'
      ORDER BY recipient`,
  );
  expect(mails).toEqual([
    { recipient: 'ali@x.test', subject: '34 AB 1 Satıldı: €1.600,00, alan Acme' },
    { recipient: 'ann@x.test', subject: '34 AB 1 is Sold: €1,600.00 by Acme' },
  ]);
  const plain = await db.query<{ title: string }>(
    sql`SELECT DISTINCT title FROM sd_core.notifications ORDER BY title`,
  );
  expect(plain.map((r) => r.title)).toEqual([
    '34 AB 1 for .',
    '34 AB 1 is Sold: 1600.00 by Acme',
    '34 AB 1 leaves on 2026-10-07',
    'Wash {it}',
  ]);
});

it('keeps out what a reader may not open, then and since', async () => {
  // The clerk may not read buyers.
  expect(await bell('can', 'tr')).toEqual(['34 AB 1, .']);
  const closed = loadSpec(files(', read: [seller]')).model;
  // A notice may not name such a field any more; the old ones are still there.
  expect(closed).toBeUndefined();
  const later = structuredClone(model);
  later.objects.find((o) => o.name === 'car')!.fields.find((f) => f.name === 'total')!.read = [
    'seller',
  ];
  expect((await bell('ann', 'en', later))[0]).toBe('34 AB 1 is Sold:  by Acme');
  const rows = await readableNotices(
    db,
    later,
    who['ann']!,
    await createInbox(db).list({ tenantId: who['ann']!.tenantId, userId: who['ann']!.userId! }),
  );
  expect(JSON.stringify(rows)).not.toContain('1600');
});

it('forgets the title of a linked record that can no longer be opened', async () => {
  const ann = who['ann']!;
  const rows = await createInbox(db).list({ tenantId: ann.tenantId, userId: ann.userId! });
  const said = async (m: SpecModel, ctx: Ctx) =>
    JSON.stringify(await readableNotices(db, m, ctx, rows));
  expect(await said(model, ann)).toContain('Acme');
  // A key that may not read buyers.
  expect(await said(model, { ...ann, limits: { read: ['car'], write: [] } })).not.toContain('Acme');
  // The link itself is closed since, or the buyer to this role.
  const field = structuredClone(model);
  field.objects.find((o) => o.name === 'car')!.fields.find((f) => f.name === 'buyer')!.read = [
    'seller',
  ];
  expect(await said(field, ann)).not.toContain('Acme');
  const object = structuredClone(model);
  delete object.objects.find((o) => o.name === 'buyer')!.permissions['boss'];
  expect(await said(object, ann)).not.toContain('Acme');
  // Or it is gone.
  const [buyer] = (await createRecordService(db, model).list(ann, 'buyer', {})).rows;
  await db.query(sql`UPDATE app_cars.buyer SET deleted_at = now() WHERE id = ${buyer!.id}`);
  expect(await said(model, ann)).not.toContain('Acme');
  expect((await bell('ann', 'en'))[0]).toBe('34 AB 1 is Sold: €1,600.00 by ');
  await db.query(sql`UPDATE app_cars.buyer SET deleted_at = NULL WHERE id = ${buyer!.id}`);
});

it('tells nobody of a record they may not open, and keeps long texts short', async () => {
  const text = files().map((f) =>
    f.path === 'objects/car.yaml'
      ? {
          ...f,
          text: f.text.replace(
            'clerk: { ops: [read] }',
            'clerk: { ops: [read], where: "status=stock" }',
          ),
        }
      : f,
  );
  const narrow = loadSpec(text).model!;
  const sam = who['sam']!;
  const records = createRecordService(db, narrow, {
    notifier: createNotifier([inAppChannel, emailChannel(noticeWords(narrow))]),
  });
  const car = await records.insert(sam, 'car', { plate: 'x'.repeat(5000) });
  await records.transition(sam, 'car', car.id, 'sell', undefined);
  const rows = await db.query<{ user_id: string; title: string; size: number }>(sql`
    SELECT user_id, title, length(words::text) AS size FROM sd_core.notifications
    WHERE record_id = ${car.id}`);
  expect(rows.map((r) => r.user_id).sort()).toEqual(
    [who['ann']!.userId, who['ali']!.userId].sort(),
  );
  for (const r of rows) expect(r.size).toBeLessThan(500);
});

it('refuses a title that names a table or a currency not everybody reads', () => {
  const check = (field: string, extra: string) =>
    loadSpec([
      {
        path: 'app.yaml',
        text: 'app: a\ncurrency: EUR\ncurrencies: [USD]\nroles: [r, s]\nrates: rate\n',
      },
      {
        path: 'objects/rate.yaml',
        text: 'object: rate\nfields: { currency: { type: select, options: [USD] }, date: date, rate: decimal }\npermissions: { r: all, s: all }\n',
      },
      {
        path: 'objects/bill.yaml',
        text: `object: bill
fields:
  total: money
  lines: { type: table, fields: { what: text } }
  cur: { type: select, options: [EUR, USD]${extra} }
  status: { type: select, options: [new, paid], default: new, readonly: true }
currency: { field: cur }
permissions: { r: all, s: all }
workflow:
  field: status
  transitions: { pay: { from: new, to: paid, notify: [{ to: r, title: '{${field}}' }] } }
`,
      },
    ]).diagnostics.map((d) => `${d.code} ${d.message}`);
  expect(check('total', '')).toEqual([]);
  expect(check('total', ', read: [s]')).toEqual([
    "SD048 the notice shows 'cur', which has read roles",
  ]);
  expect(check('lines', '')).toEqual(["WF009 '{lines}' is a table, which a title cannot say"]);
});
