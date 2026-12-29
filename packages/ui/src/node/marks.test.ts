// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Marks in a report (D-298): overdue sums per customer, in every form a report takes. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  readXlsx,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadReportView, reportCsv } from '../model/report.js';
import { reportMail } from '../text/report-mail.js';
import { reportSheet } from '../text/report-sheet.js';
import { renderReport } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const MARKS = "{ danger: '>1000', warning: '>0', success: '<=0', bar: true }";
const spec = loadSpec([
  { path: 'app.yaml', text: 'app: bills\nroles: [office]\ncurrency: EUR\n' },
  {
    path: 'objects/bill.yaml',
    text: 'object: bill\nfields:\n  customer: text\n  due: date\n  amount: money\npermissions: { office: all }\n',
  },
  {
    path: 'views/bill.yaml',
    text: `object: bill
views:
  late: { type: report, group_by: [customer], totals: true, measures: [count, { measure: 'sum:amount', label: Late, marks: ${MARKS} }] }
  shops: { type: report, group_by: [customer], measures: [{ measure: 'sum:amount where due[gte]=2028-01-01', label: Takings, marks: { danger: '<10', below_peers: 20%, above_peers: 100% } }], sort: customer, filter: 'due[gte]=2027-12-01' }
  by_month: { type: report, group_by: ['due:month', customer], measures: [{ measure: 'sum:amount', marks: { below_peers: 20% } }], filter: 'due[gte]=2028-01-01' }
  across: { type: report, group_by: [customer, 'due:month'], columns: due, measures: [{ measure: 'sum:amount', marks: { below_peers: 20% } }], filter: 'due[gte]=2028-01-01' }
  wide: { type: report, group_by: [customer, 'due:month'], columns: due, totals: true, measures: [count, { measure: 'sum:amount', marks: ${MARKS} }] }
`,
  },
]);
const model = spec.model!;
let db: Db;
let tenantId: string;
const ctx = (): Ctx => ({ tenantId, roles: ['office'] });
beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  for (const [customer, due, amount] of [
    ['Ada', '2027-01-05', '1500.00'],
    ['Ada', '2027-02-05', '500.00'],
    ['Bo', '2027-01-09', '1000.00'],
    ['Cy', '2027-02-09', '-50.00'],
  ])
    await svc.insert(ctx(), 'bill', { customer, due, amount });
}, 60_000);
afterAll(() => db.close());

const load = (view: string) =>
  loadReportView(createRecordSource(db, model, ctx()), model, 'bill', view, '', {
    lang: 'en',
    roles: ['office'],
  });

it('marks each group and no total', async () => {
  const vm = await load('late');
  expect(vm.rows.map((r) => r.marks)).toEqual([
    [undefined, { tone: 'danger', bar: 1 }],
    [undefined, { tone: 'warning', bar: 0.5 }],
    [undefined, { tone: 'success', bar: 0.025 }],
  ]);
  expect(renderReport(vm).split('\n').slice(2)).toEqual([
    expect.stringMatching(/Ada .*\| +!! €2,000\.00 \|/),
    expect.stringMatching(/Bo .*\| +! €1,000\.00 \|/),
    expect.stringMatching(/Cy .*\| +✓ -€50\.00 \|/),
    expect.stringMatching(/Total .*\| +€2,950\.00 \|/),
  ]);
  expect(reportCsv(vm)).not.toContain('!!');
  const mail = reportMail(vm, { lang: 'en', app: 'Bills' });
  expect(mail.text).toContain('!! €2,000.00');
  expect(mail.html).toMatch(/background:#fbe4e4">!! €2,000\.00</);
});

it('marks the cells of a cross table and not its total column', async () => {
  const vm = await load('wide');
  expect(vm.columns.slice(1).map((c) => c.bar)).toEqual([
    ...[undefined, 1, undefined, 1],
    ...[undefined, undefined],
  ]);
  expect(vm.rows[0]!.marks).toEqual([
    ...[undefined, { tone: 'danger', bar: 1 }],
    ...[undefined, { tone: 'warning', bar: 500 / 1500 }],
    ...[undefined, undefined],
  ]);
  // Nothing there is not a zero.
  expect(vm.rows[1]!.marks![3]).toBeUndefined();
});

it('keeps numbers in Excel, with the sign in their format', async () => {
  const file = await reportSheet(await load('late'), 'en');
  const { rows, problems } = readXlsx(file);
  expect(problems).toEqual([]);
  expect(rows.map((r) => r.cells).slice(-4)).toEqual([
    ['Ada', '2', '2000'],
    ['Bo', '1', '1000'],
    ['Cy', '1', '-50'],
    ['Total', '4', '2950'],
  ]);
});

it('marks what stands out from its peers, and says from what (D-338)', async () => {
  const svc = createRecordService(db, model);
  const shops = { A: 100, B: 110, C: 80, D: 90, E: 9, F: 200 };
  for (const [customer, amount] of Object.entries(shops))
    await svc.insert(ctx(), 'bill', { customer, due: '2028-01-05', amount: `${amount}.00` });
  // Four in the next month: too few to say what is usual.
  for (const customer of ['A', 'B', 'C', 'D'])
    await svc.insert(ctx(), 'bill', {
      ...{ customer, due: '2028-02-05' },
      amount: customer === 'D' ? '1.00' : '100.00',
    });
  // A new shop: a bill of before the year, so no takings yet.
  await svc.insert(ctx(), 'bill', { customer: 'New', due: '2027-12-30', amount: '5.00' });

  const month = await load('by_month');
  expect(month.note).toBe('Sum of Amount: ! is 20% or more below the median of its group');
  expect(month.rows.flatMap((r) => (r.marks?.[0] ? [[r.cells, r.marks[0]]] : []))).toEqual([
    [['Jan 2028', 'E', '€9.00'], { tone: 'warning', median: '€95.00' }],
  ]);
  const across = await load('across');
  expect(across.note).toContain('the median of its column');
  expect(across.rows.map((r) => r.marks?.map((m) => m?.tone))).toEqual([
    ...[undefined, undefined, undefined, undefined, ['warning', undefined], undefined],
  ]);

  const vm = await load('shops');
  expect(renderReport(vm)).toMatchInlineSnapshot(`
    "[report bill.shops] Shops · 7 group(s) · filter due[gte]=2027-12-01
    | Customer |  Takings |
    | A        |  €200.00 |
    | B        |  €210.00 |
    | C        |  €180.00 |
    | D        | ! €91.00 |
    | E        | !! €9.00 |
    | F        |  €200.00 |
    | New      |        — |
    (Takings: ! is 20% or more below or 100% or more above the median of €190.00)"
  `);
  expect(vm.rows.at(-1)!.marks).toBeUndefined();
  expect(readXlsx(await reportSheet(vm, 'en')).rows[1]!.cells[0]).toBe(vm.note);
  expect(reportMail(vm, { lang: 'en', app: 'Bills' }).text).toContain(vm.note);
  // Of a report cut short the others are not known.
  const source = createRecordSource(db, model, ctx());
  const cut = await loadReportView(
    { ...source, report: async (...a) => ({ ...(await source.report!(...a)), truncated: true }) },
    model,
    'bill',
    'shops',
    '',
    { lang: 'en', roles: ['office'] },
  );
  expect(cut.rows.map((r) => r.marks?.[0]?.tone)).toEqual([
    ...[undefined, undefined, undefined, undefined, 'danger', undefined, undefined],
  ]);
});
