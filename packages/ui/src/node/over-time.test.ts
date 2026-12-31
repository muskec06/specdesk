// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** `running` and `before: year` (D-296) against a count by hand, in the clock of the app. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, type Block, type PageDef } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import type { BlockModel, ChartModel, KpiModel } from '../model/dashboard-models.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: tr\nroles: [office]\ncurrency: EUR\ntimezone: Europe/Istanbul\n',
  },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  at: datetime
  paid: money
permissions: { office: all }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    filters: { when: { on: { booking: at } } }
    blocks:
      - chart: { object: booking, chart: line, group: at, by: month, measure: 'sum:paid', running: true, before: year, label: Sales }
      - chart: { object: booking, chart: line, group: at, by: month, before: year, label: Bookings }
      - chart: { object: booking, chart: line, group: at, by: quarter, measure: 'avg:paid', before: year, label: Mean }
      - kpi: { object: booking, measure: 'sum:paid', date: at, running: true, before: year, better: up, label: So far }
      - kpi: { object: booking, measure: count, date: at, period: month, before: year, label: Month }
      - kpi: { object: booking, measure: count, date: at, running: true, label: Alone }
`,
  },
]);
const model = spec.model!;
// No period is chosen at first, so the blocks show the year of today.
const page = (): PageDef => model.pages![0]!;

let db: Db;
let tenantId: string;
const ctx = (): Ctx => ({ tenantId, roles: ['office'] });
/** Two days a week over three years with a leap day, near midnight in Istanbul (UTC+3). */
const rows: { at: string; day: string; paid: number }[] = [];
for (let d = Date.UTC(2026, 0, 1); d < Date.UTC(2029, 2, 1); d += 3.5 * 86_400_000) {
  const at = new Date(d + 21.5 * 3_600_000);
  rows.push({
    at: at.toISOString(),
    day: new Date(at.getTime() + 3 * 3_600_000).toISOString().slice(0, 10),
    paid: Math.round((rows.length * 7.31 + 3) * 100) / 100,
  });
}
rows.push({ at: '2028-02-29T09:00:00.000Z', day: '2028-02-29', paid: 1000.55 });

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  for (const r of rows) await svc.insert(ctx(), 'booking', { at: r.at, paid: r.paid.toFixed(2) });
}, 60_000);
afterAll(() => db.close());

const load = (now: string, query = '') => {
  const at = new Date(now);
  return loadDashboard(
    createRecordSource(db, model, ctx(), at),
    model,
    page(),
    { lang: 'en', roles: ['office'], now: at },
    query,
  );
};
const block = <T extends BlockModel>(vm: { blocks: BlockModel[] }, label: string) =>
  vm.blocks.find((b) => 'label' in b && b.label === label) as T;
/** By hand: records of the days from `from` to `to`, both counted. */
const hand = (from: string, to: string) => {
  const hit = rows.filter((r) => r.day >= from && r.day <= to);
  const sum = hit.reduce((a, r) => a + r.paid, 0);
  return { count: hit.length, sum: Math.round(sum * 100) / 100, mean: sum / hit.length };
};
const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100);
const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

describe('a year on a line', () => {
  // 21:30 UTC on 14 August is the 15th in Istanbul.
  const NOW = '2028-08-14T21:30:00Z';

  it('adds up month by month beside the year before', async () => {
    const c = block<ChartModel>(await load(NOW), 'Sales');
    expect(c.lines).toEqual(['2028', '2027']);
    expect(c.points.map((p) => p.axis).slice(0, 2)).toEqual(['Jan', 'Feb']);
    expect(c.points).toHaveLength(12);
    c.points.forEach((p, i) => {
      const m = months[i]!;
      expect(p.before!.value).toBeCloseTo(hand('2027-01-01', `2027-${m}-31`).sum, 2);
      if (i > 7) return expect(p).toMatchObject({ later: true, text: '' });
      const end = i === 7 ? '15' : '31';
      const sum = hand('2028-01-01', `2028-${m}-${end}`).sum;
      expect(p.value).toBeCloseTo(sum, 2);
      // August is not over: its change looks at 15 days of both.
      expect(p.before!.change).toBe(pct(sum, hand('2027-01-01', `2027-${m}-${end}`).sum));
      return undefined;
    });
    expect(c.points[8]!.before).not.toHaveProperty('change');
    expect(c.soFar).toContain('Aug 15, 2028');
  });

  it('counts each month for itself without running, and takes means as they are', async () => {
    const vm = await load(NOW);
    const c = block<ChartModel>(vm, 'Bookings');
    expect(c.points[1]).toMatchObject({
      value: hand('2028-02-01', '2028-02-29').count,
      before: { value: hand('2027-02-01', '2027-02-28').count },
    });
    expect(c.points[7]!.value).toBe(hand('2028-08-01', '2028-08-15').count);
    expect(c.points[7]!.before).toMatchObject({
      value: hand('2027-08-01', '2027-08-31').count,
      change: pct(hand('2028-08-01', '2028-08-15').count, hand('2027-08-01', '2027-08-15').count),
    });
    const q = block<ChartModel>(vm, 'Mean');
    expect(q.points.map((p) => p.later ?? false)).toEqual([false, false, false, true]);
    expect(q.points[2]!.value).toBeCloseTo(hand('2028-07-01', '2028-08-15').mean, 1);
    expect(q.points[2]!.before!.change).toBe(
      pct(hand('2028-07-01', '2028-08-15').mean, hand('2027-07-01', '2027-08-15').mean),
    );
  });

  it('shows the period chosen for the page, still adding up from 1 January', async () => {
    const c = block<ChartModel>(await load(NOW, '?when=last_quarter'), 'Sales');
    expect(c.points.map((p) => p.key)).toEqual(['2028-04-01', '2028-05-01', '2028-06-01']);
    expect(c.points[2]!.value).toBeCloseTo(hand('2028-01-01', '2028-06-30').sum, 2);
    expect(c.points[2]!.before!.change).toBe(
      pct(hand('2028-01-01', '2028-06-30').sum, hand('2027-01-01', '2027-06-30').sum),
    );
    expect(c.soFar).toBeUndefined();
    // Over a new year it begins again.
    const two = block<ChartModel>(await load(NOW, '?when=2026-12-01..2027-02-10'), 'Sales');
    expect(two.lines).toEqual(['Shown', 'A year before']);
    expect(two.points.map((p) => p.value)).toEqual([
      expect.closeTo(hand('2026-01-01', '2026-12-31').sum, 2),
      expect.closeTo(hand('2027-01-01', '2027-01-31').sum, 2),
      expect.closeTo(hand('2027-01-01', '2027-02-10').sum, 2),
    ]);
  });
});

describe('a tile', () => {
  it.each([
    ['2028-08-14T21:30:00Z', '2028-08-15', '2027-08-15'],
    ['2028-02-29T09:00:00Z', '2028-02-29', '2027-02-28'],
    ['2028-02-28T09:00:00Z', '2028-02-28', '2027-02-28'],
    // The 28th of a year without a 29th stands beside both days.
    ['2029-02-28T09:00:00Z', '2029-02-28', '2028-02-29'],
    ['2027-12-31T20:59:00Z', '2027-12-31', '2026-12-31'],
    ['2027-12-31T21:01:00Z', '2028-01-01', '2027-01-01'],
  ])('says the year so far on %s', async (now, today, then) => {
    const vm = await load(now);
    const k = block<KpiModel>(vm, 'So far');
    const cur = hand(`${today.slice(0, 4)}-01-01`, today).sum;
    const old = hand(`${then.slice(0, 4)}-01-01`, then).sum;
    const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'EUR' });
    expect(k.value).toBe(money(cur));
    expect(k.previous).toBe(money(old));
    if (old) expect(k.change).toBe(pct(cur, old));
    expect(block<KpiModel>(vm, 'Alone').value).toBe(
      String(hand(`${today.slice(0, 4)}-01-01`, today).count),
    );
    const m = block<KpiModel>(vm, 'Month');
    expect(m.value).toBe(String(hand(`${today.slice(0, 8)}01`, today).count));
    expect(m.previous).toBe(String(hand(`${then.slice(0, 8)}01`, then).count));
    // The list behind it holds as many records.
    const list = await createRecordSource(db, model, ctx()).list('booking', m.href.split('?')[1]!);
    expect(String(list.total)).toBe(m.value);
  });

  it('says in words what it compares', async () => {
    const vm = await load('2028-08-15T09:00:00Z');
    expect(block<KpiModel>(vm, 'So far').about).toMatch(
      /^since Jan 1, 2028 · same days a year before: €/,
    );
    expect(block<KpiModel>(vm, 'Alone').about).toBe('since Jan 1, 2028');
    expect(block<KpiModel>(vm, 'Month').about).toMatch(/^This month · same days a year before: /);
    const past = await load('2028-08-15T09:00:00Z', '?when=last_year');
    expect(block<KpiModel>(past, 'So far').about).toMatch(/^since Jan 1, 2027 · a year before: €/);
    const text = renderDashboard(vm);
    expect(text).toMatch(/\| At +\| +2028 \| +2027 \| Change \|/);
    expect(text).toContain('Up to Aug 15, 2028; the change compares with the same days');
  });
});

describe('the check', () => {
  const said = (block: string) => {
    const views = `pages:\n  home:\n    type: dashboard\n    blocks:\n      - ${block}\n`;
    return loadSpec([
      { path: 'app.yaml', text: 'app: tr\nroles: [office]\n' },
      {
        path: 'objects/booking.yaml',
        text: 'object: booking\nfields:\n  at: date\n  paid: int\n  other: { type: link, to: booking }\npermissions: { office: all }\n',
      },
      { path: 'views/_app.yaml', text: views },
    ]).diagnostics.map((d) => d.message);
  };
  it.each([
    [
      'chart: { object: booking, chart: bar, group: at, by: month, before: year }',
      ['before needs chart: line'],
    ],
    [
      'chart: { object: booking, chart: line, group: at, by: week, running: true }',
      ['running needs by: month or quarter'],
    ],
    [
      'chart: { object: booking, chart: line, group: other.at, by: month, running: true }',
      ['running goes by a date of the object itself'],
    ],
    [
      "chart: { object: booking, chart: line, group: at, by: month, measure: 'avg:paid', running: true }",
      ["running adds up: 'avg:paid' does not"],
    ],
    [
      "chart: { object: booking, chart: line, group: at, by: month, filter: 'at[gte]=2027-01-01', running: true }",
      ["the filter names 'at', which running chooses itself"],
    ],
    ['kpi: { object: booking, measure: count, before: year }', ['before needs a date']],
    [
      'kpi: { object: booking, measure: count, date: at, before: year }',
      ['date and period go together'],
    ],
    ['kpi: { object: booking, measure: count, date: at, running: true, before: year }', []],
  ])('of %s', (b, want) => {
    expect(said(b)).toEqual(want);
  });
  it('leaves the block to the spec', () => {
    expect((model.pages![0]!.blocks[0] as Extract<Block, { kind: 'chart' }>).before).toBe('year');
  });
});
