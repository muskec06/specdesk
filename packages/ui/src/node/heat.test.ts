// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Heat maps (faz-32/06a, D-320): two groups of a page and of a report, on the clock of the app. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import type { ChartModel } from '../model/dashboard-models.js';
import { loadReportView } from '../model/report.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const files = (blocks: string, report = '') => [
  {
    path: 'app.yaml',
    text: 'app: ht\nroles: [office, desk]\nlanguages: [en, tr]\ntimezone: Europe/Istanbul\n',
  },
  {
    path: 'objects/call.yaml',
    text: `object: call
fields:
  at: datetime
  day: date
  cost: { type: decimal, scale: 2 }
  kind: { type: select, options: [good, bad], read: [office] }
  who: text
permissions: { office: all, desk: [read] }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:\n  home:\n    type: dashboard\n    blocks:\n${blocks}`,
  },
  ...(report ? [{ path: 'views/call.yaml', text: report }] : []),
];
const heat = (more: string) => `      - chart: { object: call, chart: heat, ${more} }\n`;
const REPORT = `object: call
views:
  busy: { type: report, group_by: ['at:weekday', 'at:hour'], columns: 'at:hour', chart: heat, totals: true }
  mean: { type: report, group_by: [kind, 'at:weekday'], measures: ['avg:cost'], chart: heat }
`;
const spec = loadSpec(
  files(
    heat("group: at, by: weekday, stack: 'at:hour', label: Busy") +
      heat("group: kind, stack: 'at:month', measure: 'sum:cost', label: Money") +
      heat("group: who, stack: kind, measure: 'avg:cost', label: Means") +
      '      - chart: { object: call, chart: bar, group: at, by: weekday, stack: kind, label: Days }\n' +
      '      - list: { object: call }\n',
    REPORT,
  ),
);
const model = spec.model!;

let db: Db;
let tenantId: string;
beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const ctx: Ctx = { tenantId, roles: ['office'] };
  const svc = createRecordService(db, model);
  // 3 May 2027 is a Monday; 22:30 UTC is half past one on Tuesday in Istanbul.
  const rows: [string, string, string | null, string][] = [
    ['2027-05-03T06:10:00Z', '4', 'good', 'Ann'],
    ['2027-05-10T06:50:00Z', '6', 'good', 'Ann'],
    ['2027-05-03T22:30:00Z', '0', 'bad', 'Bob'],
    ['2027-07-09T09:00:00Z', '-2', null, 'Bob'],
  ];
  for (const [at, cost, kind, who] of rows) await svc.insert(ctx, 'call', { at, cost, kind, who });
});
afterAll(() => db.close());

const load = async (lang: 'en' | 'tr' = 'en', role = 'office') => {
  const roles = [role];
  const seen = modelFor(model, roles);
  const page = seen.pages!.find((p) => p.name === 'home')!;
  return loadDashboard(createRecordSource(db, seen, { tenantId, roles }), seen, page, {
    lang,
    roles,
    now: new Date('2027-05-12T12:00:00Z'),
  });
};
const chartOf = (vm: Awaited<ReturnType<typeof load>>, name: string) =>
  vm.blocks.find((b): b is ChartModel => b.kind === 'chart' && b.label === name)!;
/** The cells that are something, as `row column text`. */
const cells = (c: ChartModel) =>
  c.points.flatMap((p) =>
    p.parts!.flatMap((x, k) => (x ? [`${p.label}/${c.stack!.parts[k]!.label} ${x.text}`] : [])),
  );

describe('a heat map', () => {
  it('has every weekday and hour, on the clock of the app', async () => {
    const vm = await load();
    const c = chartOf(vm, 'Busy');
    expect(c.points.map((p) => p.axis)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(c.stack!.parts).toHaveLength(24);
    expect([c.groupLabel, c.stack!.label]).toEqual(['Weekday (At)', 'Hour (At)']);
    expect(cells(c)).toEqual(['Monday/09:00 2', 'Tuesday/01:00 1', 'Friday/12:00 1']);
    expect(c.heat).toEqual({ from: 0, to: 2, low: '0', high: '2' });
    // It chooses nothing on its page; a cell leads to its records.
    expect(c.picks).toBeUndefined();
    const text = renderDashboard(vm);
    expect(text).toContain('## Busy (heat, Count, by Hour (At))');
    expect(text).toMatch(/Monday +\S/);
    expect(chartOf(await load('tr'), 'Busy').points[0]!.label).toBe('Pazartesi');
  });

  it('tells nothing from zero, fills the months between, and goes below zero', async () => {
    const vm = await load();
    const money = chartOf(vm, 'Money');
    expect(money.stack!.parts.map((p) => p.label)).toEqual(['May 2027', 'Jun 2027', 'Jul 2027']);
    expect(cells(money)).toEqual(['Good/May 2027 10', 'Bad/May 2027 0', '(none)/Jul 2027 -2']);
    expect(money.heat).toMatchObject({ from: -2, to: 10 });
    // Averages have no zero to begin at.
    const means = chartOf(vm, 'Means');
    expect(cells(means)).toEqual(['Ann/Good 5', 'Bob/Bad 0', 'Bob/(none) -2']);
    expect(means.heat).toMatchObject({ from: -2, to: 5 });
  });

  it('leads from each cell to as many records as it counts', async () => {
    const vm = await load();
    const source = createRecordSource(db, model, { tenantId, roles: ['office'] });
    const at = async (href: string) =>
      (await source.list('call', href.split('?')[1]!)).rows
        .map((r) => String(r['at']).slice(0, 16))
        .sort();
    const busy = chartOf(vm, 'Busy');
    const cell = busy.points[0]!.parts![9]!;
    expect(cell.href).toBe('/call?at[weekday]=1&at[hour]=09');
    // Two Mondays, by the clock of the app.
    expect(await at(cell.href!)).toEqual(['2027-05-03T06:10', '2027-05-10T06:50']);
    for (const p of busy.points)
      for (const x of p.parts!) if (x) expect(await at(x.href!)).toHaveLength(x.value);
    const money = chartOf(vm, 'Money');
    // No value, and a month, as the bars ask for them.
    expect(money.points.at(-1)!.parts!.at(-1)!.href).toBe(
      '/call?kind[null]=true&at[gte]=2027-06-30T21:00:00.000Z&at[lt]=2027-07-31T21:00:00.000Z',
    );
    expect(await at(money.points.at(-1)!.parts!.at(-1)!.href!)).toEqual(['2027-07-09T09:00']);
    expect(renderDashboard(vm)).toContain(
      'a cell opens its records: /call?at[weekday]=1&at[hour]=09',
    );
  });

  it('gives bars all weekdays too', async () => {
    const c = chartOf(await load(), 'Days');
    expect(c.points.map((p) => `${p.axis} ${p.text}`)).toEqual([
      'Mon 2',
      'Tue 1',
      'Wed 0',
      'Thu 0',
      'Fri 1',
      'Sat 0',
      'Sun 0',
    ]);
    expect(c.picks).toBeUndefined();
  });

  it('is not there for who may not see one of its groups', async () => {
    const vm = await load('en', 'desk');
    expect(vm.blocks.flatMap((b) => (b.kind === 'chart' ? [b.label] : []))).toEqual([
      'Busy',
      'Days',
    ]);
  });

  it('stands on a report, with the hours across its table', async () => {
    const roles = ['office'];
    const source = createRecordSource(db, model, { tenantId, roles });
    const vm = await loadReportView(source, model, 'call', 'busy', '', { lang: 'en', roles });
    expect(vm.cross!.heads.map((h) => h.label).slice(0, 3)).toEqual(['00:00', '01:00', '02:00']);
    expect(vm.cross!.heads[9]!.href).toBe('/call?at[hour]=09');
    expect(vm.rows.map((r) => r.cells[0])).toEqual(['Monday', 'Tuesday', 'Friday']);
    expect(vm.rows[0]!.href).toBe('/call?at[weekday]=1');
    expect(vm.chartModel!.points[0]!.parts![9]!.href).toBe('/call?at[weekday]=1&at[hour]=09');
    expect(cells(vm.chartModel!)).toEqual(['Monday/09:00 2', 'Tuesday/01:00 1', 'Friday/12:00 1']);
    const mean = await loadReportView(source, model, 'call', 'mean', '', { lang: 'en', roles });
    expect(mean.chartModel!.points[0]!.parts![0]!.href).toBe('/call?kind=good&at[weekday]=1');
    expect(cells(mean.chartModel!)).toEqual(['Good/Monday 5', 'Bad/Tuesday 0', '(none)/Friday -2']);
  });
});

describe('what the validator says', () => {
  const says = (more: string, report = '') =>
    loadSpec(files(heat(more), report)).diagnostics.map((d) => `${d.code} ${d.message}`);
  it('names what a heat map cannot have', () => {
    expect(says('group: kind')).toEqual(['VW004 a heat map goes by two groups']);
    expect(says('group: kind, stack: kind')).toEqual(['VW004 stack is the group itself']);
    expect(says('group: kind, stack: at')).toEqual(["VW004 'at' is a date and needs a unit"]);
    expect(says("group: kind, stack: 'at:minute'")).toEqual(["VW004 unknown date unit 'minute'"]);
    expect(says('group: day, by: hour, stack: kind')[0]).toContain("'by: hour' needs a datetime");
    expect(says("group: kind, stack: 'day:hour'")[0]).toContain("':hour' needs a datetime");
    expect(says('group: kind, stack: who, limit: 3')).toEqual(['VW004 limit needs chart: hbar']);
    const report = (groups: string) =>
      says(
        'group: kind, stack: who',
        `object: call\nviews:\n  r: { type: report, group_by: ${groups}, chart: heat }\n`,
      );
    expect(report('[kind]')).toEqual(['VW004 a heat map goes by two groups']);
    expect(report("['at:month', 'at:year']")).toEqual(["VW005 'at' is listed twice"]);
    expect(report("['at:hour', 'at:hour']")).toEqual(["VW005 'at' is listed twice"]);
    expect(report("['at:month', 'at:weekday']")).toEqual([]);
  });
});
