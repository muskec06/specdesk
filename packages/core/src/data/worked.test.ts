// SPDX-License-Identifier: AGPL-3.0-or-later
/** Defaults that are worked out: kept in step until somebody types another value (faz-40/02a). */
import { amendValues, copyValues, loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  importRows,
  testDb,
  toPhysical,
  type Ctx,
  type RecordService,
} from '../index.js';
import { recomputeObject } from '../migrate/recompute.js';

const loan = (due = '= lent_on + days', more = '') => `object: loan
fields:
  tool: { type: link, to: tool, required: true }
  days: { type: int, fetch: tool.days }
  lent_on: { type: date, default: today }
  due: { type: date, required: true, default: "${due}" }
  told: { type: date, computed: due - 1 }
  fee: { type: money, min: 0, default: "= days * 2" }
  note: { type: text }
  paid: { type: money, sum: payment.amount }
  left: { type: money, default: "= fee - paid" }
${more}permissions: { desk: all }
`;
const files = (text = loan()) => [
  { path: 'app.yaml', text: 'app: lend\ncurrency: EUR\nroles: [desk, own]\n' },
  {
    path: 'objects/tool.yaml',
    text: 'object: tool\nfields: { name: { type: text }, days: { type: int } }\npermissions: { desk: all }\n',
  },
  {
    path: 'objects/payment.yaml',
    text: 'object: payment\nfields: { loan: { type: link, to: loan }, amount: { type: money } }\npermissions: { desk: all }\n',
  },
  { path: 'objects/loan.yaml', text },
];
const told = (text?: string) =>
  loadSpec(files(text))
    .diagnostics.filter((d) => !d.code.startsWith('IN'))
    .map((d) => `${d.code} ${d.message}${d.hint ? ` (${d.hint})` : ''}`);

let db: Awaited<ReturnType<typeof testDb>>;
let model: SpecModel;
let ctx: Ctx;
let desk: RecordService;
let tool: string;
const due = (r: Record<string, unknown>) => [r['due'], r['told']];
const issue = async (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (e: { issues?: { code: string; message: string }[] }) =>
      e.issues?.map((i) => `${i.code} ${i.message}`).join() ?? String(e),
  );

beforeAll(async () => {
  expect(told()).toEqual([]);
  model = loadSpec(files()).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const p = createPlatform(db);
  const t = await p.createTenant('T');
  const user = await p.createUser({ email: 'a@example.com' });
  ctx = { tenantId: t.id, userId: user.id };
  desk = createRecordService(db, model);
  tool = (await desk.insert(ctx, 'tool', { name: 'Drill', days: 14 })).id;
}, 60_000);
afterAll(() => db.close());

describe('a default that is worked out', () => {
  const lend = (more = {}) => desk.insert(ctx, 'loan', { tool, lent_on: '2026-03-01', ...more });
  const change = (id: string, values: object) =>
    desk.update(ctx, 'loan', id, { ...values } as never, { latest: true });

  it('fills an empty field, and what is computed from it', async () => {
    const r = await lend();
    expect(due(r)).toEqual(['2026-03-15', '2026-03-14']);
    expect(Number(r['fee'])).toBe(28);
    expect(due(await lend({ due: null }))).toEqual(['2026-03-15', '2026-03-14']);
  });

  it('keeps what was typed, and follows while nothing was', async () => {
    const typed = await lend({ due: '2026-04-01' });
    expect(due(await change(typed.id, { lent_on: '2026-03-05' }))[0]).toBe('2026-04-01');
    const own = await lend();
    expect(due(await change(own.id, { note: 'x' }))[0]).toBe('2026-03-15');
    expect(due(await change(own.id, { lent_on: '2026-03-05' }))[0]).toBe('2026-03-19');
    // The day it had, promised all the same: given in the write, so it is typed.
    const held = await change(own.id, { lent_on: '2026-03-10', due: '2026-03-19' });
    expect(due(held)).toEqual(['2026-03-19', '2026-03-18']);
    expect(due(await change(own.id, { days: 3 }))[0]).toBe('2026-03-19');
    // Emptied: worked out again, and it follows from then on.
    expect(due(await change(own.id, { due: null }))[0]).toBe('2026-03-13');
    expect(due(await change(own.id, { days: 4 }))[0]).toBe('2026-03-14');
  });

  it('is checked like a typed value', async () => {
    expect(await issue(lend({ days: -1 }))).toBe("DV004 'fee' is -2.00, min 0");
    expect(await issue(lend({ lent_on: null }))).toBe(
      "DV001 'due' is required (nothing to work it out from: lent_on + days)",
    );
  });

  it('follows a count of other records, unless typed', async () => {
    const a = await lend();
    const b = await lend({ left: 5 });
    for (const x of [a, b]) await desk.insert(ctx, 'payment', { loan: x.id, amount: 8 });
    expect(Number((await desk.get(ctx, 'loan', a.id))!['left'])).toBe(20);
    expect(Number((await desk.get(ctx, 'loan', b.id))!['left'])).toBe(5);
  });

  it('follows what a hook changes, and keeps what a hook sets', async () => {
    const hooked = (fn: (doc: Record<string, unknown>) => void) =>
      createRecordService(db, model, {
        hooks: new Map([
          ['loan', { before_save: [{ name: 'h', fn: (_c: unknown, doc: never) => fn(doc) }] }],
        ]) as never,
      });
    const moved = hooked((d) => (d['lent_on'] = '2026-05-01'));
    expect(due(await moved.insert(ctx, 'loan', { tool, lent_on: '2026-03-01' }))[0]).toBe(
      '2026-05-15',
    );
    const kept = { tool, lent_on: '2026-03-01', due: '2026-03-02' };
    expect(due(await moved.insert(ctx, 'loan', kept))[0]).toBe('2026-03-02');
    const set = hooked((d) => (d['due'] = '2026-06-01'));
    expect(due(await set.insert(ctx, 'loan', { tool, lent_on: '2026-03-01' }))).toEqual([
      '2026-06-01',
      '2026-05-31',
    ]);
  });

  it('is worked out again in a copy and a correction, a typed value goes along', async () => {
    const def = model.objects.find((o) => o.name === 'loan')!;
    const own = await lend();
    const typed = await lend({ due: '2026-04-01' });
    expect(copyValues(def, own).values['due']).toBeUndefined();
    expect(copyValues(def, typed).values['due']).toBe('2026-04-01');
    expect(amendValues(def, own)).not.toHaveProperty('due');
    expect(amendValues(def, typed)['due']).toBe('2026-04-01');
  });

  it('fills an empty cell of an import, and keeps a filled one', async () => {
    const rows = [
      ['tool', 'lent_on', 'due'],
      [tool, '2026-03-01', ''],
      [tool, '2026-03-01', '2026-04-01'],
    ].map((cells, i) => ({ line: i + 1, cells }));
    const done = await importRows(
      db,
      model,
      (tx) => createRecordService(tx, model),
      ctx,
      'loan',
      rows,
      {},
    );
    expect(done).toMatchObject({ ok: true, inserted: 2 });
    const { rows: made } = await desk.list(ctx, 'loan', { limit: 2 });
    expect(made.map((r) => r['due']).sort()).toEqual(['2026-03-15', '2026-04-01']);
  });

  it('leaves stored values alone when formulas are written again', async () => {
    const r = await lend({ due: '2026-04-01' });
    await recomputeObject(db, model, toPhysical(model), 'loan');
    expect(due((await desk.get(ctx, 'loan', r.id))!)[0]).toBe('2026-04-01');
  });

  it('reads today() as the day the record was made', async () => {
    const start = loadSpec(files(loan('= today() + days'))).model!;
    const at = (day: string) =>
      createRecordService(db, start, { clock: () => new Date(`${day}T09:00:00Z`) });
    const today = new Date().toISOString().slice(0, 10);
    const r = await at(today).insert(ctx, 'loan', { tool });
    const later = await at('2099-01-01').update(ctx, 'loan', r.id, { days: 0 } as never, {
      latest: true,
    });
    expect(due(later)[0]).toBe(today);
  });
});

describe('rows', () => {
  const text = `object: order
fields:
  day: { type: date }
  lines:
    type: table
    fields:
      what: { type: text }
      qty: { type: int, required: true }
      price: { type: money, default: 10 }
      off: { type: money, min: 0, required: true, default: "= if(qty >= 10, qty * price / 10, 0)" }
      amount: { type: money, computed: qty * price - off }
  total: { type: money, computed: sum(lines.amount) }
permissions: { desk: all }
`;
  let shop: SpecModel;
  let sales: RecordService;
  type Row = Record<string, unknown>;
  const rowsOf = (r: Row) =>
    (r['lines'] as Row[]).map((x) => [x['qty'], Number(x['off']), Number(x['amount'])]);
  const change = (id: string, lines: Row[], who = sales) =>
    who.update(ctx, 'order', id, { lines } as never, { latest: true });
  const hooked = (fn: (doc: Row) => void) =>
    createRecordService(db, shop, {
      hooks: new Map([
        ['order', { before_save: [{ name: 'h', fn: (_c: unknown, doc: never) => fn(doc) }] }],
      ]) as never,
    });

  beforeAll(async () => {
    const spec = loadSpec([
      { path: 'app.yaml', text: 'app: shop\ncurrency: EUR\nroles: [desk]\n' },
      { path: 'objects/order.yaml', text },
    ]);
    expect(spec.diagnostics).toEqual([]);
    shop = spec.model!;
    await applyMigration(db, toPhysical(shop));
    sales = createRecordService(db, shop);
  }, 60_000);

  it('gives a line its value, follows, and keeps a typed one', async () => {
    const r = await sales.insert(ctx, 'order', { lines: [{ qty: 10 }, { qty: 20, off: 5 }] });
    expect(rowsOf(r)).toEqual([
      [10, 10, 90],
      [20, 5, 195],
    ]);
    expect(Number(r['total'])).toBe(285);
    // Whole rows come back with every value: the first follows, the second was typed.
    const [a, b] = r['lines'] as [Row, Row];
    const back = ({ id, qty, price, off }: Row) => ({ id, qty, price, off });
    const c = await change(r.id, [{ ...back(b), qty: 30 }, { ...back(a), qty: 40 }, { qty: 50 }]);
    expect(rowsOf(c)).toEqual([
      [30, 5, 295],
      [40, 40, 360],
      [50, 50, 450],
    ]);
    // Left out or emptied: worked out again.
    const [, , last] = c['lines'] as Row[];
    expect(rowsOf(await change(r.id, [{ id: last!['id'], qty: 50, price: 2 }]))).toEqual([
      [50, 10, 90],
    ]);
  });

  it('checks it, and names the row', async () => {
    const made = sales.insert(ctx, 'order', { lines: [{ qty: 1 }, { qty: 10, price: -1 }] });
    await expect(made).rejects.toMatchObject({
      issues: [{ target: 'order.lines[1].off', code: 'DV004' }],
    });
  });

  it('follows what a hook changes in a row, and keeps what it sets', async () => {
    const twice = hooked((d) => {
      for (const l of d['lines'] as Row[]) l['qty'] = Number(l['qty']) * 2;
    });
    const r = await twice.insert(ctx, 'order', { lines: [{ qty: 10 }, { qty: 10, off: 1 }] });
    expect(rowsOf(r)).toEqual([
      [20, 20, 180],
      [20, 1, 199],
    ]);
    const set = hooked((d) => ((d['lines'] as Row[])[0]!['off'] = 7));
    expect(rowsOf(await set.insert(ctx, 'order', { lines: [{ qty: 10 }] }))).toEqual([[10, 7, 93]]);
  });

  it('starts again in a copy, and stays when formulas are written again', async () => {
    const def = shop.objects[0]!;
    const r = await sales.insert(ctx, 'order', { lines: [{ qty: 10 }, { qty: 20, off: 5 }] });
    const lines = copyValues(def, r).values['lines'] as Row[];
    expect(lines.map((l) => 'off' in l)).toEqual([false, true]);
    await recomputeObject(db, shop, toPhysical(shop), 'order');
    expect(rowsOf((await sales.get(ctx, 'order', r.id))!)).toEqual(rowsOf(r));
  });
});

describe('check', () => {
  it('says what a formula cannot be', () => {
    expect(told(loan('lent_on + days'))).toEqual([
      expect.stringMatching(/^SD\d+ .*\(use a value of the type .* "= lent_on \+ 14"\)$/),
    ]);
    expect(told(loan('= lent_on + dys'))).toEqual([
      "EX002 unknown field 'dys' (col 11) (did you mean 'days'?)",
    ]);
    expect(told(loan('= days'))).toEqual(["EX004 gives number, but 'due' is date (col 1)"]);
    expect(told(loan('= told + 1'))).toEqual(['EX005 cycle: due -> told -> due']);
    expect(told(loan('=', ''))).toHaveLength(1);
  });

  it('knows where it cannot stand, and who would see too much', () => {
    const both = '  x: { type: int, computed: days, default: "= days" }\n';
    expect(told(loan(undefined, both))).toEqual([
      "SD062 'x' is computed; nobody types it (remove default, or computed)",
    ]);
    const secret = '  cost: { type: int, read: [own] }\n  x: { type: int, default: "= cost" }\n';
    expect(told(loan(undefined, secret).replace('desk: all', 'desk: all, own: all'))).toEqual([
      expect.stringContaining("SD048 shows 'cost' to desk"),
    ]);
    const about =
      '  born: { type: date, personal: true }\n  x: { type: date, default: "= born" }\n';
    expect(loadSpec(files(loan(undefined, about))).warnings?.map((w) => w.message)).toEqual([
      "'x' is computed from personal data ('born')",
    ]);
  });
});
