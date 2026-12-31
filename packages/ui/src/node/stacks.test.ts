// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Stacked charts of a page (faz-31/06a, D-307): the parts by name, in both languages, by role. */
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
import type { Lang } from '../i18n.js';
import { loadDashboard } from '../model/dashboard.js';
import type { ChartModel } from '../model/dashboard-models.js';
import { renderDashboard } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const files = (blocks: string) => [
  { path: 'app.yaml', text: 'app: st\nroles: [office, desk]\nlanguages: [en, tr]\n' },
  {
    path: 'objects/maker.yaml',
    text: 'object: maker\ntitle_field: name\nfields: { name: text, land: { type: select, options: [de, it] } }\npermissions: { office: all, desk: [read] }\n',
  },
  {
    path: 'objects/cost.yaml',
    text: `object: cost
fields:
  day: date
  paid: { type: decimal, scale: 2 }
  maker: { type: link, to: maker, read: [office] }
  kind: { type: select, options: [{ value: rent, label: { en: Rent, tr: Kira } }, { value: food, label: { en: Food, tr: Gıda } }] }
  note: longtext
permissions: { office: all, desk: [read] }
`,
  },
  {
    path: 'views/_app.yaml',
    text: `pages:\n  home:\n    type: dashboard\n    blocks:\n${blocks}`,
  },
];
const block = (more: string) =>
  `      - chart: { object: cost, group: day, by: month, measure: 'sum:paid', ${more} }\n`;
const spec = loadSpec(
  files(
    block('chart: bar, stack: kind, label: Kinds') +
      block('chart: line, stack: maker, label: Makers') +
      block('chart: bar, stack: maker.land, label: Lands') +
      block('chart: bar, beside: maker, label: Beside') +
      [
        "chart: hbar, group: maker, label: Largest, measure: 'sum:paid'",
        'chart: hbar, group: maker, limit: 2, stack: kind, label: Two',
        'chart: hbar, group: kind, label: Steps',
      ]
        .map((x) => `      - chart: { object: cost, ${x} }\n`)
        .join('') +
      '      - list: { object: cost }\n',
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
  const makers: string[] = [];
  for (let i = 0; i < 10; i++)
    makers.push(
      (await svc.insert(ctx, 'maker', { name: `Maker ${i}`, land: i % 2 ? 'de' : 'it' })).id,
    );
  const rows: [string, string, number | null, string | null][] = [
    ['2027-05-03', '0.10', 0, 'food'],
    ['2027-05-04', '0.20', 0, 'food'],
    ['2027-05-05', '5', 1, 'rent'],
    ['2027-06-01', '7', null, null],
    ...makers.map((_, i): [string, string, number, string] => [
      '2027-06-02',
      `${i + 10}`,
      i,
      'rent',
    ]),
  ];
  for (const [day, paid, m, kind] of rows)
    await svc.insert(ctx, 'cost', { day, paid, maker: m === null ? null : makers[m]!, kind });
}, 60_000);
afterAll(() => db.close());

const load = async (lang: Lang = 'en', roles = ['office'], query = '') => {
  const seen = modelFor(model, roles);
  const vm = await loadDashboard(
    createRecordSource(db, model, { tenantId, roles }),
    seen,
    seen.pages![0]!,
    { lang, roles },
    query,
  );
  const of = (l: string) => vm.blocks.find((b) => 'label' in b && b.label === l) as ChartModel;
  return { vm, of };
};
const names = (c: ChartModel) => c.stack!.parts.map((p) => p.label);

describe('a stacked chart', () => {
  it('has the parts in the order of the choices, those without a value last', async () => {
    const c = (await load()).of('Kinds');
    expect(names(c)).toEqual(['Rent', 'Food', '(none)']);
    expect(c.points.map((p) => [p.label, p.text, p.detail])).toEqual([
      ['May 2027', '5.3', 'Rent 5, Food 0.3'],
      ['Jun 2027', '152', 'Rent 145, (none) 7'],
    ]);
    expect(names((await load('tr')).of('Kinds'))).toEqual(['Kira', 'Gıda', '(boş)']);
  });

  it('names linked records and puts the small ones together', async () => {
    const c = (await load()).of('Makers');
    // 11 parts: seven of their own, the four others in one.
    expect(names(c)).toHaveLength(8);
    expect(names(c).slice(0, 2)).toEqual(['Maker 9', 'Maker 8']);
    expect(names(c).at(-1)).toBe('Others');
    expect(names((await load('tr')).of('Makers')).at(-1)).toBe('Diğerleri');
    for (const p of c.points)
      expect(p.parts!.reduce((a, x) => a + (x?.value ?? 0), 0)).toBeCloseTo(p.value, 6);
    expect(names((await load()).of('Lands'))).toEqual(['De', 'It', '(none)']);
  });

  it('reads the same as text, and marks what is chosen', async () => {
    const { vm } = await load('en', ['office'], '_pick=cost.day@month:2027-05-01');
    const text = renderDashboard(vm).split('\n');
    const at = text.findIndex((l) => l.startsWith('## Kinds'));
    expect(text[at]).toBe('## Kinds (bar, Sum of Paid, by Kind)');
    expect(text.slice(at + 1, at + 5).join('\n')).toMatch(
      /Rent.*Food.*none[^]*\* May 2027.*5\.3 .*5 .*0\.3 .*—/,
    );
  });

  it('is a plain chart for who may not see the parts', async () => {
    const c = (await load('en', ['desk'])).of('Makers');
    expect(c.stack).toBeUndefined();
    expect(c.points.map((p) => p.text)).toEqual(['5.3', '152']);
  });
});

describe('bars side by side and lying (faz-31/06c)', () => {
  it('has four parts at most, the others together', async () => {
    const c = (await load()).of('Beside');
    expect(c.stack!.beside).toBe(true);
    expect(names(c)).toEqual(['Maker 9', 'Maker 8', 'Maker 7', 'Others']);
    expect(c.points[1]!.parts!.map((p) => p?.text)).toEqual(['19', '18', '17', '98']);
    for (const p of c.points)
      expect(p.parts!.reduce((a, x) => a + (x?.value ?? 0), 0)).toBeCloseTo(p.value, 6);
  });

  it('puts names in the order of their size, the rest together', async () => {
    const { vm, of } = await load();
    const all = of('Largest').points;
    // 11 groups: ten makers and the records without one (7), which are the smallest.
    expect(all.map((p) => p.label).slice(0, 2)).toEqual(['Maker 9', 'Maker 8']);
    expect(all).toHaveLength(11);
    expect([all.at(-1)!.label, all.at(-1)!.text, all.at(-1)!.rest]).toEqual(['Others', '7', true]);
    const two = of('Two');
    expect(two.points.map((p) => [p.label, p.text])).toEqual([
      ['Maker 0', '3'],
      ['Maker 1', '2'],
      ['Others', '9'],
    ]);
    expect(two.points.at(-1)!.detail).toBe('Rent 8, (none) 1');
    // Choices keep their own order.
    expect(of('Steps').points.map((p) => p.label)).toEqual(['Rent', 'Food', '(none)']);
    const text = renderDashboard(vm);
    expect(text).toContain('## Two (hbar, Count, by Kind)');
  });

  it('marks the chosen name, never the others', async () => {
    const plain = (await load()).of('Two');
    const id = plain.points[0]!.key!;
    const { of, vm } = await load('en', ['office'], `_pick=cost.maker:${id}`);
    expect(of('Two').picked).toBe(id);
    expect(of('Two').points.map((p) => p.text)).toEqual(['3', '2', '9']);
    expect(renderDashboard(vm)).toMatch(/\* Maker 0/);
    expect(renderDashboard(vm)).not.toMatch(/\* Others/);
  });
});

describe('the check', () => {
  it.each([
    ['chart: donut, stack: kind', 'a donut has no stack'],
    ['chart: line, stack: kind, before: year', 'stack does not go with before'],
    ['chart: line, beside: kind', 'beside needs chart: bar or hbar'],
    ['chart: donut, beside: kind', 'a donut has no beside'],
    ['chart: bar, beside: kind, stack: maker', 'stack and beside show the same parts'],
    ['chart: bar, limit: 5', 'limit needs chart: hbar'],
    ['chart: hbar, limit: 5', 'limit does not go with by'],
    ['chart: bar, stack: day', 'stack is the group itself'],
    ['chart: bar, stack: nope', "unknown field 'nope'"],
    ['chart: bar, stack: note', "'note' is longtext; stack goes by text/select/bool/link fields"],
  ])('of %s', (more, want) => {
    expect(loadSpec(files(block(more))).diagnostics.map((d) => d.message)).toEqual([want]);
  });
  it('asks for what adds up', () => {
    const b = block('chart: bar, stack: kind').replace('sum:', 'avg:');
    expect(loadSpec(files(b)).diagnostics.map((d) => d.message)).toEqual([
      "parts of 'avg:paid' do not add up",
    ]);
  });
});
