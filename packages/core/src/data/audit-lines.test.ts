// SPDX-License-Identifier: AGPL-3.0-or-later
/** The rows of a table in the history (faz-41/02b): which came, went and changed. */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sql, testDb } from '../db/index.js';
import type { Db } from '../db/types.js';
import { memoryStore } from '../files/index.js';
import { applyMigration } from '../migrate/index.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/index.js';
import { auditMisfits } from './audit-chain.js';
import { createEraser, createPersonalData, createRecordService, type Ctx } from './index.js';

const app = (rows: string, sizes = 'small, { value: big, label: { en: Very big } }'): SpecModel => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: rows\nroles: [boss]\n' },
    {
      path: 'objects/trip.yaml',
      text: `object: trip
fields:
  title: text
  ${rows}
      size: { type: select, options: [${sizes}] }
permissions: { boss: all }
`,
    },
  ]);
  expect(r.diagnostics).toEqual([]);
  return r.model!;
};
const first = app(
  `guests:
    type: table
    fields:
      who: { type: text, personal: true }
      seat: int`,
);
let db: Db;
let ctx: Ctx;
let who: { tenantId: string; userId: string };
beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(first), { model: first });
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  const u = await pf.createUser({ email: 'ann@x.test' });
  await pf.addMember(tenantId, u.id, ['boss']);
  who = { tenantId, userId: u.id };
  ctx = { ...who, roles: ['boss'] };
});
afterAll(() => db.close());

type Rows = Record<string, unknown>[];
/** The change of `guests` that each write makes after the first. */
async function told(...steps: Rows[]): Promise<unknown[]> {
  const svc = createRecordService(db, first);
  let doc = await svc.insert(ctx, 'trip', { title: 'North', guests: steps[0] });
  for (const guests of steps.slice(1))
    doc = await svc.update(ctx, 'trip', doc.id, { guests, version: doc.version });
  const all = await svc.history(ctx, 'trip', doc.id);
  return all.reverse().map((e) => e.changes['guests']);
}

it('says which rows came, went and changed, sent with their id or without', async () => {
  const [ann, bob] = [
    { who: 'Ann', seat: 1 },
    { who: 'Bob', seat: 2 },
  ];
  expect(
    await told(
      [ann, bob],
      [ann, { ...bob, seat: 3 }],
      [ann, { ...bob, seat: 3 }, { who: 'Cem', size: 'big' }],
      [
        { ...bob, seat: 3 },
        { who: 'Cem', size: 'big' },
      ],
      [
        { who: 'Cem', size: 'big' },
        { ...bob, seat: 3 },
      ],
    ),
  ).toEqual([
    [0, 2],
    [2, 2, [{ n: 2, was: { who: 'Bob', seat: 2 }, is: { who: 'Bob', seat: 3 } }]],
    [2, 3, [{ n: 3, is: { who: 'Cem', size: 'big' } }]],
    [3, 2, [{ n: 1, was: ann }]],
    // Only another order.
    [2, 2, []],
  ]);
  // By its id a row is the same one wherever it stands now.
  const svc = createRecordService(db, first);
  const doc = await svc.insert(ctx, 'trip', { guests: [ann, bob] });
  const [a, b] = doc['guests'] as Rows;
  await svc.update(ctx, 'trip', doc.id, { guests: [b!, { ...a, seat: 9 }], version: doc.version });
  expect((await svc.history(ctx, 'trip', doc.id)).map((e) => e.changes['guests'])).toContainEqual([
    2,
    2,
    [{ n: 2, was: { who: 'Ann', seat: 1 }, is: { who: 'Ann', seat: 9 } }],
  ]);
});

it('keeps a short name beside a change, never a long text', async () => {
  const x = 'x'.repeat(9_990);
  const [, change] = await told([{ who: x, seat: 1 }], [{ who: x, seat: 2 }]);
  expect(change).toEqual([1, 1, [{ n: 1, was: { seat: 1 }, is: { seat: 2 } }]]);
});

it('keeps so many of a long table, and says how many more there were', async () => {
  const many = (seat: number, text = '') =>
    Array.from({ length: 120 }, (_, i) => ({ who: `G${i}${text}`, seat }));
  const [, all, long] = await told(many(1), many(2), many(3, 'x'.repeat(900)));
  const lines = (all as [number, number, Rows])[2];
  expect(lines).toHaveLength(51);
  expect(lines.at(-1)).toEqual({ more: 70 });
  const cut = (long as [number, number, Rows])[2];
  expect(JSON.stringify(cut).length).toBeLessThan(21_000);
  expect(cut.at(-1)).toEqual({ more: 120 - (cut.length - 1) });
});

it('goes with new names, and says an option that has gone by its label', async () => {
  const svc = createRecordService(db, first);
  const doc = await svc.insert(ctx, 'trip', { guests: [{ who: 'Dee', seat: 4 }] });
  const id = doc.id;
  await svc.update(ctx, 'trip', id, {
    guests: [{ who: 'Dee', seat: 5, size: 'big' }],
    version: doc.version,
  });
  const cleared = (await svc.get(ctx, 'trip', id))!;
  await svc.update(ctx, 'trip', id, {
    guests: [{ who: 'Dee', seat: 5, size: 'small' }],
    version: cleared.version,
  });
  await db.query(sql`UPDATE app_rows.trip__guests SET size = 'small' WHERE size = 'big'`);
  const next = app(
    `people:
    type: table
    renamed_from: guests
    fields:
      name: { type: text, personal: true, renamed_from: who }
      chair: { type: int, renamed_from: seat }`,
    'small',
  );
  await applyMigration(db, toPhysical(next), { model: next });
  const now = createRecordService(db, next);
  const [entry] = (await now.history(ctx, 'trip', id)).filter(
    (e) =>
      (e.changes['people']?.[2]?.[0] as { is?: object })?.is &&
      'chair' in (e.changes['people']![2]![0] as { is: object }).is,
  );
  expect(entry!.changes).toEqual({
    people: [
      1,
      1,
      [
        // The name says which row it is; it did not change.
        {
          n: 1,
          was: { name: 'Dee', chair: 4, size: null },
          is: { name: 'Dee', chair: 5, size: 'big' },
        },
      ],
    ],
  });
  expect(entry!.names).toEqual({ options: { 'people.size': { big: { en: 'Very big' } } } });
  expect(await auditMisfits(db)).toEqual([]);

  // Erasing: a row that is no more still names the person in the history.
  const store = memoryStore();
  const doc2 = await now.insert(ctx, 'trip', {
    title: 'South',
    people: [
      { name: 'Jonas Weber', chair: 1 },
      { name: 'Elif', chair: 2 },
    ],
  });
  await now.update(ctx, 'trip', doc2.id, {
    people: [{ name: 'Elif', chair: 3 }],
    version: doc2.version,
  });
  await db.query(sql`INSERT INTO sd_core.comments (id, tenant_id, app, object, record_id, author_id, body)
    VALUES (gen_random_uuid(), ${who.tenantId}, 'rows', 'trip', ${doc2.id}, ${who.userId}, 'Jonas Weber called')`);
  const { records } = await createPersonalData(db, next).find(who.tenantId, 'weber');
  expect(records.map((r) => r.id)).toEqual([doc2.id]);
  await createEraser(db, next, store).erase(who, 'weber', records);
  const said = await db.query(sql`SELECT changes::text AS c FROM sd_core.audit
    WHERE record_id = ${doc2.id} ORDER BY at, id`);
  expect(JSON.stringify(said)).not.toMatch(/Weber/);
  expect(
    (await now.history(ctx, 'trip', doc2.id))
      .filter((e) => e.action === 'update')
      .map((e) => e.changes),
  ).toEqual([{ people: [2, 1] }]);
  expect((await createPersonalData(db, next).find(who.tenantId, 'weber')).records).toEqual([]);
  expect((await now.get(ctx, 'trip', doc2.id))!['people']).toMatchObject([{ name: 'Elif' }]);
  expect(await auditMisfits(db)).toEqual([]);
});
