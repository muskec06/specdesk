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
