// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** One group of a report across (D-295): bookings of a training centre per category and month. */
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadReportView, reportCsv } from '../model/report.js';
import { renderReport } from '../text/render.js';
import { reportMail } from '../text/report-mail.js';
import { reportSheet } from '../text/report-sheet.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: training\nroles: [office]\ncurrency: EUR\ntimezone: Europe/Istanbul\n',
  },
  {
    path: 'objects/course.yaml',
    text: `object: course
title_field: name
fields:
  name: { type: text, required: true }
  category: { type: select, options: [safety, language] }
permissions: { office: all }
`,
  },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  course: { type: link, to: course }
  starts_at: datetime
  state: { type: select, options: [requested, confirmed, attended], default: requested }
  room: text
  price: money
  hours: { type: decimal, scale: 1 }
permissions: { office: all }
`,
  },
  {
    path: 'views/booking.yaml',
    text: `object: booking
views:
  sales: { type: report, group_by: [course.category, 'starts_at:month'], columns: starts_at, measures: [count, 'sum:price'], totals: true }
  turned: { type: report, group_by: ['starts_at:month', state], columns: state, measures: ['avg:hours'], totals: true, sort: -starts_at }
  rooms: { type: report, group_by: [state, room], columns: room, measures: ['sum:price'], totals: true, sort: '-sum:price', chart: bar }
  three: { type: report, group_by: [state, 'starts_at:month', course], columns: 'starts_at:month', measures: [count] }
`,
  },
]);
const model = spec.model!;
const ctx = (): Ctx => ({ tenantId, roles: ['office'] });
let db: Db;
let tenantId: string;

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  const add = async (object: string, doc: object) =>
    (await svc.insert(ctx(), object, { ...doc })).id;
  const fire = await add('course', { name: 'Fire', category: 'safety' });
  const thai = await add('course', { name: 'Thai', category: 'language' });
  for (const [course, starts_at, state, room, price, hours] of [
    // 22:30 on 31 January in UTC is February in Istanbul.
    [fire, '2027-01-31T22:30:00Z', 'confirmed', 'A', '100.10', '1'],
    [fire, '2027-02-10T08:00:00Z', 'attended', 'B', '50.20', '2'],
    [fire, '2027-05-10T08:00:00Z', 'attended', 'A', '10.00', '6'],
    [thai, '2027-02-11T08:00:00Z', 'confirmed', 'B', '7.05', '4'],
    [thai, undefined, 'requested', undefined, '1.00', '3'],
  ])
    await add('booking', {
      course,
      state,
      price,
      hours,
      ...(starts_at ? { starts_at } : {}),
      ...(room ? { room } : {}),
    });
});
afterAll(() => db.close());

const load = (view: string, query = '') =>
  loadReportView(createRecordSource(db, model, ctx()), model, 'booking', view, query, {
    lang: 'en',
    roles: ['office'],
  });
const lines = async (view: string, query = '') => {
  const vm = await load(view, query);
  return [
    vm.columns.map((c) => c.label).join(' | '),
    ...vm.rows.map((r) => r.cells.join(' | ')),
    ...(vm.totals ? [vm.totals.join(' | ')] : []),
  ];
};

describe('a cross table', () => {
  it('puts the months across, empty ones in their place, and adds up', async () => {
    const vm = await load('sales');
    expect(vm.cross!.heads.map((h) => h.label)).toEqual([
      'Feb 2027',
      'Mar 2027',
      'Apr 2027',
      'May 2027',
      '(none)',
      'Total',
    ]);
    expect(vm.cross!.measures).toHaveLength(2);
    expect(vm.rows.map((r) => r.values)).toEqual([
      [2, 150.3, null, null, null, null, 1, 10, null, null, 3, 160.3],
      [1, 7.05, null, null, null, null, null, null, 1, 1, 2, 8.05],
    ]);
    expect(vm.totalValues).toEqual([3, 157.35, null, null, null, null, 1, 10, 1, 1, 5, 168.35]);
    expect(vm.rows[0]!.cells.slice(0, 5)).toEqual(['Safety', '2', '€150.30', '', '']);
  });

  it('is the same table in Excel, in a file for people, in text and in an email', async () => {
    const vm = await load('sales');
    const rows = readXlsx(await reportSheet(vm, 'en')).rows.map((r) => r.cells);
    const head = rows.findIndex((r) => r[0] === 'Category');
    expect(rows[head]!.slice(0, 3)).toEqual([
      'Category',
      'Feb 2027 · Count',
      'Feb 2027 · Sum of Price',
    ]);
    const body = rows.slice(head + 1, head + 3);
    const total = rows[head + 3]!;
    // Every column adds up to the last row, every row to its last two cells.
    for (let i = 1; i <= 12; i++)
      expect(body.reduce((a, r) => a + Number(r[i] ?? 0), 0)).toBeCloseTo(Number(total[i] ?? 0), 6);
    for (const r of [...body, total])
      for (const m of [1, 2])
        expect([0, 2, 4, 6, 8].reduce((a, i) => a + Number(r[i + m] ?? 0), 0)).toBeCloseTo(
          Number(r[10 + m]),
          6,
        );
    expect(reportCsv(vm)).toContain('Safety,2,€150.30,,,,,1,€10.00,,,3,€160.30');
    expect(renderReport(vm)).toContain('across Starts At');
    const mail = reportMail(await load('turned'), { lang: 'en', app: 'T' });
    expect(mail.text).toContain('Requested');
    expect(mail.html).toMatch(/<p>In the cells: Average hours/i);
  });

  it('takes averages from the records, options in their order, rows as sorted', async () => {
    expect(await lines('turned')).toEqual([
      'Starts At | Requested | Confirmed | Attended | Total',
      'May 2027 |  |  | 6 | 6',
      'Feb 2027 |  | 2.5 | 2 | 2.3',
      '(none) | 3 |  |  | 3',
      '3 | 2.5 | 4 | 3.2',
    ]);
    const vm = await load('rooms');
    // By their totals, though no single cell says so; the chart shows the same totals.
    expect(vm.rows.map((r) => r.cells.join(' | '))).toEqual([
      'Confirmed | €100.10 | €7.05 |  | €107.15',
      'Attended | €10.00 | €50.20 |  | €60.20',
      'Requested |  |  | €1.00 | €1.00',
    ]);
    expect(vm.chartModel!.points.map((p) => [p.label, p.value])).toEqual([
      ['Confirmed', 107.15],
      ['Attended', 60.2],
      ['Requested', 1],
    ]);
    expect(await lines('three')).toEqual([
      'State | Course | Feb 2027 | Mar 2027 | Apr 2027 | May 2027 | (none)',
      'Requested | Thai |  |  |  |  | 1',
      'Confirmed | Fire | 1 |  |  |  | ',
      'Confirmed | Thai | 1 |  |  |  | ',
      'Attended | Fire | 1 |  |  | 1 | ',
    ]);
  });

  it('leads from a cell, a row and a column to their records', async () => {
    const vm = await load('rooms', 'price[gt]=5');
    const at = async (href: string) => {
      const q = href.split('?')[1]!;
      const page = await createRecordSource(db, model, ctx()).list('booking', q);
      return page.rows.map((r) => Number(r['price'])).sort((a, b) => a - b);
    };
    expect(await at(vm.rows[0]!.hrefs![0]!)).toEqual([100.1]);
    expect(await at(vm.rows[0]!.href!)).toEqual([7.05, 100.1]);
    expect(await at(vm.cross!.heads[0]!.href!)).toEqual([10, 100.1]);
    // Over a link no list filters: rows lead nowhere, a month does.
    const sales = await load('sales');
    expect(sales.rows[0]!.href).toBeUndefined();
    expect(sales.rows[0]!.hrefs!.every((x) => x === undefined)).toBe(true);
    expect(sales.cross!.heads[0]!.href).toContain('starts_at[gte]=2027-01-31T21:00:00.000Z');
    expect((await load('sales', 'price[gt]=1000')).rows).toEqual([]);
  });
});
