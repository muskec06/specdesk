// SPDX-License-Identifier: AGPL-3.0-or-later
/** Lines that read the record they are in: `<object>.<field>` (faz-41/03). */
import { copyValues, loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
} from '../index.js';
import { recomputeObject } from '../migrate/recompute.js';

const load = (portions = '= order.guests', more = '') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: feast\ncurrency: EUR\nroles: [cook, boss]\n' },
    {
      path: 'objects/order.yaml',
      text: `object: order
fields:
  guests: { type: int, required: true${more} }
  rate: { type: decimal }
  lines:
    type: table
    fields:
      dish: text
      portions: { type: int, min: 1, default: "${portions}" }
      cost: { type: money, computed: portions * order.rate }
  total: { type: money, computed: sum(lines.cost) }
  note: { type: text, default: "= if(guests > 5, 'big', 'small')" }
permissions: { cook: all, boss: all }
`,
    },
  ]);
const told = (portions?: string, more?: string) =>
  load(portions, more).diagnostics.map((d) => `${d.code} ${d.message} (${d.hint})`);

let model: SpecModel;
let db: Awaited<ReturnType<typeof testDb>>;
let ctx: Ctx;
beforeAll(async () => {
  const r = load();
  expect(r.diagnostics).toEqual([]);
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const tenantId = (await pf.createTenant('T')).id;
  ctx = { tenantId, roles: ['cook'] };
});
afterAll(() => db.close());

type Row = Record<string, unknown>;
const lines = (doc: Row) => (doc['lines'] as Row[]).map((l) => [l['portions'], l['cost']]);

it('fills a line from its record, follows it, and keeps what was typed', async () => {
  const svc = createRecordService(db, model);
  const first = await svc.insert(ctx, 'order', {
    guests: 10,
    rate: '2',
    lines: [{ dish: 'Soup' }, { dish: 'Pie', portions: 4 }],
  });
  expect(lines(first)).toEqual([
    [10, '20.0000'],
    [4, '8.0000'],
  ]);
  // Only the record is sent: its lines follow, and what adds them up.
  const more = await svc.update(ctx, 'order', first.id, { guests: 12, version: first.version });
  expect(lines(more)).toEqual([
    [12, '24.0000'],
    [4, '8.0000'],
  ]);
  expect(more['total']).toBe('32.0000');
  expect((await svc.history(ctx, 'order', first.id))[0]!.changes).toMatchObject({
    guests: [10, 12],
    lines: [2, 2, [{ n: 1, was: { portions: 10 }, is: { portions: 12 } }]],
  });
  // Both are sent, the lines as they were read.
  const both = await svc.update(ctx, 'order', first.id, {
    guests: 20,
    lines: (more['lines'] as Row[]).map(({ id, dish, portions }) => ({ id, dish, portions })),
    version: more.version,
  });
  expect(lines(both).map(([p]) => p)).toEqual([20, 4]);
  // Something else changes: the lines are not written.
  const other = await svc.update(ctx, 'order', first.id, { note: 'x', version: both.version });
  expect(Object.keys((await svc.history(ctx, 'order', first.id))[0]!.changes)).toEqual(['note']);

  const { values } = copyValues(model.objects[0]!, other);
  expect(values['lines']).toEqual([{ dish: 'Soup' }, { dish: 'Pie', portions: 4 }]);
  await recomputeObject(db, model, toPhysical(model), 'order');
  expect(lines((await svc.get(ctx, 'order', first.id))!)).toEqual([
    [20, '40.0000'],
    [4, '8.0000'],
  ]);
  await expect(
    svc.update(ctx, 'order', first.id, { guests: 0, version: other.version }),
  ).rejects.toThrow(/lines\[0\]\.portions/);
});

it('follows a field of the record that a hook changes', async () => {
  const more = (_c: unknown, d: Row) => void (d['guests'] = Number(d['guests']) + 1);
  const hooks = new Map([['order', { before_save: [{ name: 'more', fn: more }] }]]) as never;
  const svc = createRecordService(db, model, { hooks });
  const doc = await svc.insert(ctx, 'order', { guests: 5, lines: [{}, { portions: 2 }] });
  expect(lines(doc).map(([p]) => p)).toEqual([6, 2]);
  const next = await svc.update(ctx, 'order', doc.id, { rate: '1', version: doc.version });
  expect(lines(next).map(([p]) => p)).toEqual([7, 2]);
});

it('says what a line cannot read', () => {
  expect(told('= guests')).toEqual([
    "EX002 unknown field 'guests' (col 1) (of the record it is order.guests)",
  ]);
  expect(told('= order.guest')).toEqual([
    "EX002 'guest' is not a field of order (col 1) (did you mean 'guests'?)",
  ]);
  expect(told('= order.total')).toEqual([
    "EX003 'order.total' is worked out itself; a line reads what is typed or fetched (col 1) (write what 'total' is worked out from)",
  ]);
  expect(told('= sum(order.guests)')[0]).toMatch(/^EX003 sum\(\) needs <table>\.<field> values/);
  expect(told('= order.note')[0]).toMatch(/^EX003/);
  expect(told(undefined, ', read: [boss]').join()).toContain(
    "SD048 shows 'guests' to cook, who cannot read it (give the table 'lines' the same read roles)",
  );
  expect(load(undefined, ', personal: true').warnings?.map((w) => w.message)).toContain(
    "'portions' is computed from personal data ('order.guests')",
  );
});
