// SPDX-License-Identifier: AGPL-3.0-or-later
/** Offers in lira, euro and dollar in one app (faz-23/02a): signs in lists, sums in lira. */
import {
  applyMigration,
  createRecordService,
  testDb,
  toPhysical,
  uuidv7,
  type Ctx,
  type Db,
  type Doc,
} from '@specdesk/core';
import { loadSpec, modelFor, type SpecModel } from '@specdesk/spec';
import {
  createRecordSource,
  loadBoardView,
  loadDashboard,
  loadListView,
  loadPrintView,
  loadReportView,
  renderDashboard,
  renderList,
  renderPrint,
  renderReport,
} from '@specdesk/ui/node';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const { model, diagnostics } = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: shop\nroles: [boss, blind]\ncurrency: TRY\ncurrencies: [EUR, USD]\nrates: fx\ntimezone: Europe/Istanbul\n',
  },
  {
    path: 'objects/fx.yaml',
    text: `object: fx
fields:
  currency: { type: select, required: true, options: [EUR, USD] }
  date: { type: date, required: true }
  rate: { type: decimal, required: true }
permissions: { boss: all }
`,
  },
  {
    path: 'objects/offer.yaml',
    text: `object: offer
naming: "OFF-{###}"
currency: { field: currency, date: day }
fields:
  day: date
  state: { type: select, options: [open, won] }
  currency: { type: select, options: [TRY, EUR, USD], read: [boss] }
  cap: { type: money, currency: app }
  lines:
    type: table
    fields:
      item: text
      qty: int
      price: money
      amount: { type: money, computed: qty * price }
  total: { type: money, computed: sum(lines.amount) }
permissions: { boss: all, blind: [read] }
`,
  },
  {
    path: 'views/offer.yaml',
    text: `object: offer
views:
  list: { type: list, columns: [record_name, total, cap], sort: record_name }
  board: { type: kanban, group_by: state, card: [total] }
  by_currency: { type: report, group_by: [currency], measures: ["sum:total", "max:total", count], totals: true }
  by_item: { type: report, group_by: [lines.item], measures: ["sum:lines.amount"], totals: true }
  won: { type: report, group_by: [state], measures: ["sum:total where state=won"] }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    blocks:
      - kpi: { object: offer, measure: "sum:total", label: Offers }
      - kpi: { object: offer, measure: "sum:cap", label: Limits }
`,
  },
]);
const app: SpecModel = model!;

let db: Db;
let boss: Ctx;
let records: ReturnType<typeof createRecordService>;
let offers: Doc[];
const o = { lang: 'en' as const, roles: ['boss'] };

beforeAll(async () => {
  expect(diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(app));
  records = createRecordService(db, app);
});
afterAll(() => db.close());

const rate = (currency: string, date: string, value: string, ctx = boss) =>
  records.insert(ctx, 'fx', { currency, date, rate: value });
const offer = (currency: string | null, day: string | null, price: string, more = {}) =>
  records.insert(boss, 'offer', {
    currency,
    day,
    state: 'open',
    lines: [{ item: price === '10' ? 'nut' : 'bolt', qty: 1, price }],
    ...more,
  });

beforeEach(async () => {
  boss = { tenantId: uuidv7(), userId: uuidv7(), roles: ['boss'] };
  await rate('EUR', '2026-12-01', '40');
  await rate('EUR', '2026-12-10', '41.5');
  await rate('USD', '2026-12-01', '35.2');
  // Typed twice for one day: the later one counts. Deleted, zero and foreign ones do not.
  await rate('EUR', '2026-12-10', '41.6');
  const wrong = await rate('EUR', '2026-12-10', '999');
  await records.remove(boss, 'fx', wrong.id);
  await rate('EUR', '2026-12-10', '0');
  await rate('EUR', '2026-12-10', '888', { ...boss, tenantId: uuidv7() });
  offers = [
    await offer('TRY', '2026-12-05', '1000', { cap: '5', state: 'won' }),
    await offer('EUR', '2026-12-05', '100.50', { cap: '7' }),
    await offer('EUR', '2026-12-10', '10', { state: 'won' }),
    await offer('USD', '2026-12-20', '99.99'),
    await offer(null, '2026-12-20', '50'),
  ];
});
const source = (ctx = boss) => createRecordSource(db, app, ctx);

it('adds up three currencies as a person would by hand', async () => {
  // 1000 + 100.50 × 40 + 10 × 41.6 + 99.99 × 35.2 (3519.648, to cents) + 50
  const byHand = 1000 + 4020 + 416 + 3519.65 + 50;
  const r = await loadReportView(source(), app, 'offer', 'by_currency', '', o);
  const text = renderReport(r);
  expect(byHand).toBe(9005.65);
  expect(text).toContain('TRY 9,005.65');
  expect(text).toMatch(/EUR\s+.*TRY 4,436\.00.*TRY 4,020\.00.*2/);
  expect(text).toMatch(/USD\s+.*TRY 3,519\.65/);
  expect(text).toContain('(Amounts in TRY, at the rate of the day of each record)');
  // The same through the child rows, and with a condition on the measure.
  const items = renderReport(await loadReportView(source(), app, 'offer', 'by_item', '', o));
  expect(items).toMatch(/nut\s+.*TRY 416\.00/i);
  expect(items).toContain('TRY 9,005.65');
  const won = renderReport(await loadReportView(source(), app, 'offer', 'won', '', o));
  expect(won).toContain('TRY 1,416.00');
  const [direct] = await records.aggregate(boss, 'offer', {
    group: { field: 'day', by: 'month' },
    measures: [{ fn: 'avg', field: 'total' }],
  });
  expect(Number(direct!.values[0])).toBeCloseTo(byHand / 5, 6);
});

it('says so on a tile, and only where amounts were converted', async () => {
  const page = await loadDashboard(source(), app, app.pages![0]!, o);
  expect(renderDashboard(page)).toContain(
    '# Offers: TRY 9,005.65\n(Amounts in TRY, at the rate of the day of each record)',
  );
  expect(renderDashboard(page)).toMatch(/# Limits: TRY 12\.00(\n|$)(?!\(Amounts)/);
});

it('never guesses a rate that is missing', async () => {
  const early = await offer('USD', '2026-11-30', '5');
  await expect(
    records.aggregate(boss, 'offer', { measures: [{ fn: 'sum', field: 'total' }] }),
  ).rejects.toMatchObject({
    code: 'DA016',
    message: `offer.currency DA016 no rate for USD on 2026-11-30 (${early.record_name}); rates are in fx`,
    hint: 'add a fx record: USD, dated 2026-11-30 or earlier',
  });
  // Counting needs no rate, nor do amounts that are not asked for.
  expect(
    await records.aggregate(boss, 'offer', {
      measures: [{ fn: 'count' }, { fn: 'sum', field: 'cap' }],
    }),
  ).toMatchObject([{ values: [6, '12.0000'] }]);
  const won = await loadReportView(source(), app, 'offer', 'won', '', o);
  expect(renderReport(won)).toContain('TRY 1,416.00');
  await rate('USD', '2026-11-30', '35');
  const [sum] = await records.aggregate(boss, 'offer', {
    measures: [{ fn: 'sum', field: 'total' }],
  });
  expect(Number(sum!.values[0])).toBe(9180.65);
});

it('takes the day a record was made, on the clock of the app, when it has no date', async () => {
  boss = { ...boss, tenantId: uuidv7() };
  const made = await offer('EUR', null, '1');
  const local = new Date(new Date(String(made['created_at'])).getTime() + 3 * 3_600_000);
  await rate('EUR', local.toISOString().slice(0, 10), '40');
  const [sum] = await records.aggregate(boss, 'offer', {
    measures: [{ fn: 'sum', field: 'total' }],
  });
  expect(Number(sum!.values[0])).toBe(40);
});

it('shows each amount in the currency of its record', async () => {
  const list = renderList(await loadListView(source(), app, 'offer', '', o));
  expect(list).toMatch(/TRY 1,000\.00.*TRY 5\.00/);
  expect(list).toMatch(/€100\.50.*TRY 7\.00/);
  expect(list).toMatch(/\$99\.99/);
  expect(list).toMatch(/TRY 50\.00/);
  const print = renderPrint(
    (await loadPrintView(source(), app, 'offer', offers[1]!.id, undefined, o))!,
  );
  expect(print).toContain('€100.50');
  expect(print).not.toContain('TRY 100.50');
  // Who may not read the currency gets the number alone.
  const blind = { ...boss, roles: ['blind'] };
  const seen = renderList(
    await loadListView(source(blind), modelFor(app, ['blind']), 'offer', '', {
      ...o,
      roles: ['blind'],
    }),
  );
  expect(seen).toMatch(/ 100\.50/);
  expect(seen).not.toMatch(/€|TRY 100/);
});

it('adds up a board column that mixes currencies in the currency of the app', async () => {
  const sums = async () =>
    (await loadBoardView(source(), app, 'offer', 'board', '', o)).columns.map((c) => c.sum);
  // Without a rate for one of its records a mixed column has no sum.
  expect(await sums()).toEqual(['TRY 7,589.65', 'TRY 1,416.00']);
  await offer('USD', '2026-11-30', '5');
  expect(await sums()).toEqual([undefined, undefined]);
  boss = { ...boss, tenantId: uuidv7() };
  await offer('EUR', null, '3');
  await offer('EUR', null, '4.5');
  expect(await sums()).toEqual(['€7.50', undefined]);
});
