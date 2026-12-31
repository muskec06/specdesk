// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** `running` and `before: year` in reports (D-297) against a count by hand and a page's chart. */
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
import { loadDashboard } from '../model/dashboard.js';
import type { ChartModel } from '../model/dashboard-models.js';
import { loadReportView, reportCsv } from '../model/report.js';
import { reportSheet } from '../text/report-sheet.js';
import { renderReport } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const APP = 'app: tr\nroles: [office]\ncurrency: EUR\ntimezone: Europe/Istanbul\n';
const spec = loadSpec([
  { path: 'app.yaml', text: APP },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  at: datetime
  kind: { type: select, options: [safety, language, rare] }
  paid: money
permissions: { office: all }
`,
  },
  {
    path: 'views/booking.yaml',
    text: `object: booking
views:
  year:
    type: report
    group_by: 'at:month'
    measures:
      - { measure: 'sum:paid', label: So far, running: true, before: year }
      - { measure: 'sum:paid', label: Month, before: year }
      - { measure: 'avg:paid', label: Mean, before: year }
      - count
    totals: true
    chart: line
  kinds: { type: report, group_by: [kind, 'at:quarter'], measures: [{ measure: 'sum:paid', running: true }, { measure: count, before: year }], totals: true }
  months: { type: report, group_by: ['at:month', kind], measures: [{ measure: 'sum:paid', running: true, before: year }] }
  across: { type: report, group_by: [kind, 'at:month'], columns: at, measures: [{ measure: 'sum:paid', running: true }, { measure: count, before: year }], totals: true, sort: '-sum:paid' }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    blocks:
      - chart: { object: booking, chart: line, group: at, by: month, measure: 'sum:paid', running: true, before: year, label: Sales }
`,
  },
]);
const model = spec.model!;
// 21:30 UTC on 14 August is the 15th in Istanbul.
const NOW = new Date('2028-08-14T21:30:00Z');

let db: Db;
let tenantId: string;
const ctx = (): Ctx => ({ tenantId, roles: ['office'] });
/** Two a week near midnight in Istanbul (UTC+3); `rare` only in March, in both years. */
const rows: { at: string; day: string; kind: string; paid: number }[] = [];
const add = (at: Date, kind: string, paid: number) =>
  rows.push({
    at: at.toISOString(),
    day: new Date(at.getTime() + 3 * 3_600_000).toISOString().slice(0, 10),
    kind,
    paid,
  });
for (let d = Date.UTC(2026, 0, 1); d < Date.UTC(2028, 11, 20); d += 3.5 * 86_400_000)
  add(
    new Date(d + 21.5 * 3_600_000),
    ['safety', 'language'][rows.length % 2]!,
    Math.round((rows.length * 7.31 + 3) * 100) / 100,
  );
add(new Date('2027-03-05T09:00:00Z'), 'rare', 100.1);
add(new Date('2028-03-09T09:00:00Z'), 'rare', 250.25);
add(new Date('2028-02-29T09:00:00Z'), 'safety', 1000.55);

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  for (const r of rows)
    await svc.insert(ctx(), 'booking', { at: r.at, kind: r.kind, paid: r.paid.toFixed(2) });
}, 60_000);
afterAll(() => db.close());

const source = () => createRecordSource(db, model, ctx(), NOW);
const load = (view: string, query = '') =>
  loadReportView(source(), model, 'booking', view, query, {
    lang: 'en',
    roles: ['office'],
    now: NOW,
  });
/** By hand: records of the days from `from` to `to`, both counted. */
const hand = (from: string, to: string, kind?: string) => {
  const hit = rows.filter((r) => r.day >= from && r.day <= to && (!kind || r.kind === kind));
  const sum = Math.round(hit.reduce((a, r) => a + r.paid, 0) * 100) / 100;
  return { n: hit.length, sum, mean: Math.round((sum / hit.length) * 100) / 100 };
};
const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100);
const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08'];

describe('a year in a report', () => {
  it('counts up to today beside the same days a year before', async () => {
    const vm = await load('year');
    expect(vm.columns.map((c) => c.label)).toEqual([
      'At',
      ...['So far', 'So far, a year before', 'So far, change'],
      ...['Month', 'Month, a year before', 'Month, change'],
      ...['Mean', 'Mean, a year before', 'Mean, change'],
      'Count',
    ]);
    expect(vm.rows).toHaveLength(8);
    vm.rows.forEach((r, i) => {
      const m = MONTHS[i]!;
      const end = i === 7 ? '15' : '31';
      const far = [2028, 2027].map((y) => hand(`${y}-01-01`, `${y}-${m}-${end}`));
      const own = [2028, 2027].map((y) => hand(`${y}-${m}-01`, `${y}-${m}-${end}`));
      // An average of amounts comes with all its digits.
      expect(r.values.map((x) => (x === null ? x : Math.round(x * 100) / 100))).toEqual([
        ...[far[0]!.sum, far[1]!.sum, pct(far[0]!.sum, far[1]!.sum)],
        ...[own[0]!.sum, own[1]!.sum, pct(own[0]!.sum, own[1]!.sum)],
        ...[own[0]!.mean, own[1]!.mean, pct(own[0]!.mean, own[1]!.mean)],
        own[0]!.n,
      ]);
    });
    const [a, b] = [hand('2028-01-01', '2028-08-15'), hand('2027-01-01', '2027-08-15')];
    expect(vm.totalValues!.slice(0, 6)).toEqual([
      ...[a.sum, b.sum, pct(a.sum, b.sum)],
      ...[a.sum, b.sum, pct(a.sum, b.sum)],
    ]);
    expect(vm.note).toBe('From Jan 1, 2028 to Aug 15, 2028; beside it the same days a year before');
  });

  it('says what the chart of a page says', async () => {
    const vm = await load('year');
    const page = await loadDashboard(source(), model, model.pages![0]!, {
      lang: 'en',
      roles: ['office'],
      now: NOW,
    });
    const chart = page.blocks[0] as ChartModel;
    const now = chart.points.filter((p) => !p.later);
    expect(vm.rows.map((r) => r.cells[1])).toEqual(now.map((p) => p.text));
    expect(vm.rows.map((r) => r.values[2])).toEqual(now.map((p) => p.before!.change));
    // Its own chart has both lines too.
    expect(vm.chartModel!.lines).toEqual(['2028', '2027']);
    expect(vm.chartModel!.points.map((p) => p.text)).toEqual(now.map((p) => p.text));
    expect(vm.chartModel!.points[7]!.before!.text).toBe(vm.rows[7]!.cells[2]);
  });

  it('leads to as many records as it counts', async () => {
    const vm = await load('year');
    for (const i of [1, 7]) {
      const list = await source().list('booking', vm.rows[i]!.href!.split('?')[1]!);
      expect(list.total).toBe(vm.rows[i]!.values.at(-1));
    }
  });

  it('goes by the days of the filter and begins the sum on 1 January', async () => {
    const vm = await load('year', 'at[gte]=2027-05-10&at[lt]=2027-07-01');
    expect(vm.rows.map((r) => r.keys[0])).toEqual(['2027-05-01', '2027-06-01']);
    expect(vm.rows[0]!.values.slice(0, 2)).toEqual([
      hand('2027-01-01', '2027-05-31').sum,
      hand('2026-01-01', '2026-05-31').sum,
    ]);
    expect(vm.rows[0]!.values.slice(3, 5)).toEqual([
      hand('2027-05-10', '2027-05-31').sum,
      hand('2026-05-10', '2026-05-31').sum,
    ]);
    // Over a new year it begins again, and has no total.
    const two = await load('year', 'at[gte]=2026-12-01&at[lt]=2027-02-01');
    expect(two.rows.map((r) => r.values[0])).toEqual([
      hand('2026-01-01', '2026-12-31').sum,
      hand('2027-01-01', '2027-01-31').sum,
    ]);
    expect(two.totals!.slice(0, 4)).toEqual([
      ...['—', '—', '—'],
      `€${hand('2026-12-01', '2027-01-31').sum.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
    ]);
    // Filters on other fields hold in both years.
    const rare = await load('year', 'kind=rare');
    expect(rare.rows.map((r) => r.keys[0]).length).toBe(6);
    expect(rare.rows[0]!.values.slice(0, 3)).toEqual([250.25, 100.1, 150]);
    expect(rare.rows[5]!.values.slice(0, 4)).toEqual([250.25, 100.1, 150, 0]);
    await expect(load('year', 'at[ne]=2027-05-10')).rejects.toThrow(/one stretch of days/);
  });

  it('adds up groups only where that says something', async () => {
    const kinds = await load('kinds');
    // A group that stands still keeps its sum in the quarters after.
    const rare = kinds.sections!.find((s) => s.label.toLowerCase() === 'rare')!;
    expect(rare.rows.map((i) => kinds.rows[i]!.values)).toEqual([
      [250.25, 1, 1, 0],
      [250.25, 0, 0, null],
      [250.25, 0, 0, null],
    ]);
    expect(rare.subtotal).toEqual(['', '1', '1', '0%']);
    const months = await load('months');
    const aug = months.sections!.at(-1)!;
    expect(aug.rows.map((i) => months.rows[i]!.keys[1])).toEqual(['safety', 'language', 'rare']);
    const [a, b] = [hand('2028-01-01', '2028-08-15').sum, hand('2027-01-01', '2027-08-15').sum];
    expect(aug.subtotal[0]).toBe(`€${a.toLocaleString('en-US', { minimumFractionDigits: 2 })}`);
    expect(aug.subtotal[2]).toBe(`+${pct(a, b)}%`);
  });

  it('stands in a cross table', async () => {
    const vm = await load('across');
    expect(vm.cross!.heads.map((h) => h.label).slice(-2)).toEqual(['Aug 2028', 'Total']);
    const rare = vm.rows.at(-1)!;
    expect(rare.keys).toEqual(['rare']);
    // Four values a month; nothing before March, the same sum after it.
    expect(rare.values.slice(4, 16)).toEqual([
      ...[null, null, null, null],
      ...[250.25, 1, 1, 0],
      ...[250.25, 0, 0, null],
    ]);
    const all = hand('2028-01-01', '2028-08-15');
    const old = hand('2027-01-01', '2027-08-15');
    const end = [all.sum, all.n, old.n, pct(all.n, old.n)];
    expect(vm.totalValues!.slice(-4)).toEqual(end);
    expect(vm.totalValues!.slice(-8, -7)).toEqual([all.sum]);
  });

  it('reaches text, CSV and Excel', async () => {
    const vm = await load('year');
    const change = `+${vm.rows[0]!.values[2]!}%`;
    expect(renderReport(vm)).toContain('So far, change');
    expect(renderReport(vm)).toContain('(From Jan 1, 2028 to Aug 15, 2028;');
    expect(reportCsv(vm).split('\r\n')[1]).toContain(change);
    const { rows: sheet } = await readXlsx(await reportSheet(vm, 'en'));
    expect(JSON.stringify(sheet)).toContain('a year before');
  });
});

describe('the check', () => {
  const said = (group: string, measure: string) =>
    loadSpec([
      { path: 'app.yaml', text: APP },
      {
        path: 'objects/booking.yaml',
        text: 'object: booking\nfields:\n  at: date\n  paid: int\npermissions: { office: all }\n',
      },
      {
        path: 'views/booking.yaml',
        text: `object: booking\nviews:\n  r: { type: report, group_by: ['${group}'], measures: [${measure}] }\n`,
      },
    ]).diagnostics.map((d) => d.message);
  it.each([
    ['at:month', "{ measure: 'sum:paid', running: true, before: year }", []],
    ['at:quarter', "{ measure: 'avg:paid', before: year }", []],
    ['at:week', '{ measure: count, before: year }', ['before needs a group by month or quarter']],
    ['paid', '{ measure: count, running: true }', ['running needs a group by month or quarter']],
    [
      'at:month',
      "{ measure: 'avg:paid', running: true }",
      ["running adds up: 'avg:paid' does not"],
    ],
    [
      'at:month',
      "{ measure: 'count where at[gte]=2027-01-01', before: year }",
      ["a condition of the measure names 'at', which before chooses itself"],
    ],
  ])('of %s with %s', (group, measure, want) => {
    expect(said(group, measure)).toEqual(want);
  });
});
