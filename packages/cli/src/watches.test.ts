// SPDX-License-Identifier: AGPL-3.0-or-later
/** A stock that falls below its limit (faz-31/07a): the job, its words and the bell. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  lookAtWatches,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { beforeAll, expect, it } from 'vitest';
import { watchWords } from './watch-words.js';

const spec = (watch: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: st\nroles: [buyer, clerk]\nlanguages: [en, tr]\n' },
    {
      path: 'objects/item.yaml',
      text: 'object: item\ntitle_field: name\nfields: { name: text }\npermissions: { buyer: all, clerk: [read] }\n',
    },
    {
      path: 'objects/move.yaml',
      text: 'object: move\nfields:\n  item: { type: link, to: item, required: true }\n  qty: { type: decimal, scale: 1, required: true }\npermissions: { buyer: all, clerk: [read] }\n',
    },
    {
      path: 'views/move.yaml',
      text: `object: move
views:
  stock:
    type: report
    label: { en: Stock, tr: Stok }
    group_by: [item]
    measures:
      - count
      - { measure: 'sum:qty', marks: { danger: '<10' }${watch} }
`,
    },
  ]);
const WATCH = ', watch: { to: buyer, back: 5 }';

let db: Db;
let model: SpecModel;
let ctx: Ctx;
let minute = 0;
const items: string[] = [];
beforeAll(async () => {
  const s = spec(WATCH);
  expect(s.diagnostics).toEqual([]);
  model = s.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const other = await pf.createTenant('Other');
  ctx = { tenantId: t.id };
  for (const [name, roles, lang, tenant] of [
    ['ann', ['buyer'], 'en', t.id],
    ['can', ['buyer', 'clerk'], 'tr', t.id],
    ['dee', ['clerk'], 'en', t.id],
    ['eve', ['buyer'], 'en', other.id],
  ] as const) {
    const u = await pf.createUser({ email: `${name}@x.test` });
    await pf.addMember(tenant, u.id, [...roles]);
    await db.query(sql`UPDATE sd_core.users SET lang = ${lang} WHERE id = ${u.id}`);
  }
  const svc = createRecordService(db, model);
  for (const name of ['Bolt', 'Nut', 'Pin', 'Cap', 'Rod'])
    items.push((await svc.insert(ctx, 'item', { name })).id);
}, 60_000);

const move = (item: number, qty: string) =>
  createRecordService(db, model).insert(ctx, 'move', { item: items[item]!, qty });
/** Ten minutes later: who was told what since. */
const look = async (m = model) => {
  await db.query(sql`DELETE FROM sd_core.notifications`);
  const now = new Date(Date.UTC(2027, 4, 20, 9, 10 * minute++));
  await lookAtWatches(db, m, now, { say: watchWords(() => m) });
  const rows = await db.query<{ email: string; title: string; link: string }>(
    sql`SELECT u.email, n.title, n.link FROM sd_core.notifications n
      JOIN sd_core.users u ON u.id = n.user_id ORDER BY 1`,
  );
  expect(rows.every((r) => r.link === '/move/views/stock')).toBe(true);
  return rows.map((r) => `${r.email.split('@')[0]}: ${r.title}`);
};

it('is told once, and again only after it had recovered', async () => {
  await move(0, '40');
  expect(await look()).toEqual([]);
  await move(0, '-32.5');
  expect(await look()).toEqual([
    'ann: Critical: Stock · Bolt: 7.5 (limit <10)',
    'can: Kritik: Stok · Bolt: 7,5 (sınır <10)',
  ]);
  await move(0, '-1');
  expect(await look()).toEqual([]);
  // 11.5 is back over the limit, but not by five.
  await move(0, '5');
  expect(await look()).toEqual([]);
  await move(0, '-5');
  expect(await look()).toEqual([]);
  await move(0, '9');
  expect(await look()).toEqual([]);
  await move(0, '-9');
  expect(await look()).toHaveLength(2);
  const kept = await db.query<{ tone: string; value: string; open: boolean }>(
    sql`SELECT tone, value, closed_at IS NULL AS open FROM sd_core.watches ORDER BY opened_at`,
  );
  expect(kept.map((r) => [r.tone, Number(r.value), r.open])).toEqual([
    ['danger', 6.5, false],
    ['danger', 6.5, true],
  ]);
});

it('says several at once in one notice', async () => {
  for (const i of [1, 2, 3, 4]) await move(i, '1');
  const [ann] = await look();
  expect(ann).toMatch(/^ann: Critical: Stock · \w+: 1; \w+: 1; \w+: 1; 1 more \(limit <10\)$/);
});

it('is over when its records or its watch are gone', async () => {
  const svc = createRecordService(db, model);
  const open = async () =>
    (await db.query(sql`SELECT 1 FROM sd_core.watches WHERE closed_at IS NULL`)).length;
  expect(await open()).toBe(5);
  const { rows } = await svc.list(ctx, 'move', {
    where: [{ field: 'item', op: 'eq', value: items[4]! }],
  });
  for (const r of rows) await svc.remove(ctx, 'move', r.id);
  expect(await look()).toEqual([]);
  expect(await open()).toBe(4);
  expect(await look(spec('').model!)).toEqual([]);
  expect(await open()).toBe(0);
});
