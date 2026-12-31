// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** From a year to its months and weeks (faz-31/06b, D-308), against a count by hand. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Lang } from '../i18n.js';
import { loadDashboard } from '../model/dashboard.js';
import type { BlockModel, ChartModel, KpiModel } from '../model/dashboard-models.js';
import { openOf } from '../model/picks.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: op\nroles: [office]\nlanguages: [en, tr]\ntimezone: Europe/Istanbul\n',
  },
  {
    path: 'objects/sale.yaml',
    text: `object: sale
fields:
  at: datetime
  paid: { type: decimal, scale: 2 }
  kind: { type: select, options: [a, b] }
permissions: { office: all }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:
  home:
    type: dashboard
    filters: { when: { on: { sale: at } } }
    blocks:
      - chart: { object: sale, chart: bar, group: at, by: year, label: Years }
      - tabs:
          - label: One
            blocks:
              - chart: { object: sale, chart: line, group: at, by: month, stack: kind, label: Months }
      - chart: { object: sale, chart: line, group: at, by: month, before: year, label: Beside }
      - chart: { object: sale, chart: donut, group: kind, label: Kinds }
      - chart: { object: sale, chart: bar, group: at, by: week, label: Weeks }
      - kpi: { object: sale, measure: count, label: All }
      - kpi: { object: sale, measure: count, date: at, period: month, label: Period }
`,
  },
]);
const model = spec.model!;
let db: Db;
let tenantId: string;
/** A sale each day of 2026 and 2027, some minutes after midnight in Istanbul. */
const days: { day: string; kind: string }[] = [];
for (let d = Date.UTC(2026, 0, 1); d < Date.UTC(2028, 0, 1); d += 86_400_000)
  days.push({ day: new Date(d).toISOString().slice(0, 10), kind: days.length % 3 ? 'a' : 'b' });

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  const ctx: Ctx = { tenantId, roles: ['office'] };
  for (const { day, kind } of days) {
    const at = new Date(Date.parse(`${day}T00:05:00Z`) - 3 * 3_600_000).toISOString();
    await svc.insert(ctx, 'sale', { at, kind, paid: '1' });
  }
}, 60_000);
afterAll(() => db.close());

const now = new Date('2027-05-20T09:00:00Z');
const load = async (query = '', lang: Lang = 'en') => {
  const o = { lang, roles: ['office'], now };
  const source = createRecordSource(db, model, { tenantId, roles: ['office'] }, now);
  const vm = await loadDashboard(source, model, model.pages![0]!, o, query);
  const flat = (bs: BlockModel[]): BlockModel[] =>
    bs.flatMap((b) => (b.kind === 'tabs' ? b.tabs.flatMap((t) => flat(t.blocks)) : [b]));
  const of = <T extends BlockModel>(l: string) =>
    flat(vm.blocks).find((b) => 'label' in b && b.label === l) as T;
  const bars = (l: string) => of<ChartModel>(l).points.map((p) => `${p.key} ${p.value}`);
  return { vm, of, bars, kpi: (l: string) => of<KpiModel>(l).value };
};
const MAY = '_in=sale.at@month:2027-05-01';
const WEEKS = [
  '2027-04-26 2',
  '2027-05-03 7',
  '2027-05-10 7',
  '2027-05-17 7',
  '2027-05-24 7',
  '2027-05-31 1',
];

describe('an opened period', () => {
  it('shows the months of a year in the chart by years, and narrows the others', async () => {
    const p = await load('_in=sale.at@year:2026-01-01');
    expect(p.bars('Years')).toHaveLength(12);
    expect(p.bars('Years')[1]).toBe('2026-02-01 28');
    expect(p.of<ChartModel>('Years')).toMatchObject({
      inside: 'week',
      picks: 'sale.at@month',
      opened: { text: '2026', back: '', part: 'sale.at@year:2026-01-01' },
    });
    // A chart by months has nothing to open there: it follows.
    expect(p.bars('Months')).toHaveLength(12);
    expect(p.of<ChartModel>('Months').opened).toBeUndefined();
    expect(p.kpi('All')).toBe('365');
    expect(p.vm.pick!.text).toBe('At: 2026');
  });

  it('goes on to the weeks of a month; a week at its edge has only its days', async () => {
    const p = await load(MAY);
    expect(p.bars('Years')).toEqual(WEEKS);
    expect(p.bars('Months')).toEqual(WEEKS);
    expect(p.bars('Weeks')).toEqual(WEEKS);
    expect(p.kpi('All')).toBe('31');
    expect(p.kpi('Period')).toBe('31');
    // The way back differs: the chart by years came over the year.
    expect(p.of<ChartModel>('Years').opened!.back).toBe('sale.at@year:2027-01-01');
    expect(p.of<ChartModel>('Months').opened!.back).toBe('');
    // The one with the year before keeps its months and marks this one.
    expect(p.of<ChartModel>('Beside')).toMatchObject({ picked: '2027-05-01' });
    expect(p.of<ChartModel>('Beside').points).toHaveLength(12);
  });

  it('is narrowed by a part inside it', async () => {
    const edge = await load(`${MAY}&_pick=sale.at@week:2027-04-26`);
    expect(edge.bars('Months')).toEqual(WEEKS);
    expect(edge.of<ChartModel>('Months').picked).toBe('2027-04-26');
    expect(edge.kpi('All')).toBe('2');
    const period = edge.of<KpiModel>('Period');
    expect([period.value, period.previous]).toEqual(['2', '2']);
    expect(edge.vm.pick!.text).toBe('At: Week of Apr 26, 2027');
    const query = new URLSearchParams(edge.vm.pick!.href.split('?')[1]);
    expect([...query.values()]).toEqual(['2027-04-30T21:00:00.000Z', '2027-05-02T21:00:00.000Z']);
    // One of another field stands beside it.
    const kind = await load(`${MAY}&_pick=sale.kind:b`);
    const b = days.filter((d) => d.day.startsWith('2027-05') && d.kind === 'b').length;
    expect(kind.kpi('All')).toBe(String(b));
    expect(kind.vm.pick!.text).toBe('At: May 2027 · Kind: B');
  });

  it('reads as text', async () => {
    const text = renderDashboard((await load(MAY)).vm);
    expect(text).toContain('inside May 2027; around it: ?_in=sale.at@year:2027-01-01');
    expect(text).toContain('inside May 2027; around it: without _in');
    expect(renderDashboard((await load()).vm)).toMatch(
      /_pick=sale\.at@year:2026-01-01\|2027-01-01\nopens by month: \?_in=/,
    );
  });

  it('takes no other address', () => {
    const open = (v: string) =>
      openOf(model, model.pages![0]!, `_in=${v}`, { lang: 'en', roles: ['office'] });
    expect(open('sale.at@month:2027-05-01')).toMatchObject({ by: 'month', key: '2027-05-01' });
    for (const v of [
      'sale.at@month:2027-05-02',
      'sale.at@week:2027-05-03',
      'sale.at@quarter:2027-04-01',
      'sale.at@month:2027-13-01',
      'sale.kind:a',
      'nope.at@month:2027-05-01',
      'sale.constructor@month:2027-05-01',
      '',
    ])
      expect([v, open(v)]).toEqual([v, undefined]);
  });
});
