// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type ReportViewDef } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { CROSS_CELLS, reportFilter, runReport, type ReportResult } from './report.js';
import { uuidv7 } from './uuid.js';

const loaded = loadSpec([
  { path: 'app.yaml', text: 'app: rep\nroles: [boss, clerk]\n' },
  {
    path: 'objects/sale.yaml',
    text: `object: sale
fields:
  region: { type: select, options: [north, south] }
  day: date
  amount: { type: decimal, precision: 12, scale: 2 }
  open: bool
  lines:
    type: table
    fields:
      sku: text
      qty: int
permissions:
  boss: all
  clerk: { ops: all, only: own }
`,
  },
  {
    path: 'objects/move.yaml',
    text: `object: move
fields:
  kind: { type: select, options: [in, out, move] }
  a: { type: select, options: [x, y] }
  b: { type: select, options: [x, y] }
  qty: int
permissions:
  boss: all
`,
  },
  {
    path: 'views/move.yaml',
    text: `object: move
views:
  bal:
    type: report
    group_by: ["a|-b"]
    measures: [sum:qty, count, "sum:qty where kind=move", "count minus kind=out"]
    totals: true
  kinds:
    type: report
    group_by: [kind]
    measures: [count]
  kinds_down:
    type: report
    group_by: [kind]
    measures: [count]
    sort: -kind
`,
  },
  {
    path: 'views/sale.yaml',
    text: `object: sale
views:
  by_region:
    type: report
    filter: "open=true"
    group_by: [region, day:month]
    measures: [count, "sum:amount", "avg:amount"]
    sort: -sum:amount
    totals: true
  overall:
    type: report
    measures: [count, "max:amount"]
  shares:
    type: report
    group_by: [region]
    measures: ["share where open=true", "share where region=north of open=true", "share where lines.qty[gt]=2"]
    totals: true
  open_share:
    type: report
    group_by: [region]
    measures: ["share where open=true", "share where amount[gt]=5 of open=true"]
    totals: true
  by_sku:
    type: report
    filter: "open=true"
    group_by: [lines.sku]
    measures: [count, "sum:lines.qty"]
    totals: true
`,
  },
]);
if (!loaded.model) throw new Error(JSON.stringify(loaded.diagnostics));
const model = loaded.model;
const def = model.objects.find((o) => o.name === 'sale')!;
const view = (name: string) => model.views!.find((v) => v.name === name) as ReportViewDef;

let db: Db;
let rs: RecordService;
const tenant = uuidv7();
const boss: Ctx = { tenantId: tenant, userId: uuidv7(), roles: ['boss'] };
const clerk: Ctx = { tenantId: tenant, userId: uuidv7(), roles: ['clerk'] };
const other: Ctx = { tenantId: uuidv7(), userId: uuidv7(), roles: ['boss'] };

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  rs = createRecordService(db, model);
  const a = (qty: number) => ({ sku: 'a', qty });
  const rows: [Ctx, string | null, string, string, boolean, object[]][] = [
    [boss, 'north', '2027-01-03', '10.50', true, [a(2), { sku: 'b', qty: 1 }]],
    [boss, 'north', '2027-01-20', '4.25', true, []],
    [boss, 'south', '2027-02-01', '100', true, [a(5)]],
    [clerk, 'south', '2027-02-14', '7', true, [a(3)]],
    [clerk, null, '2027-03-01', '1', true, []],
    [boss, 'north', '2027-01-05', '999', false, [a(100)]],
    [other, 'north', '2027-01-05', '50', true, [a(9)]],
  ];
  for (const [ctx, region, day, amount, open, lines] of rows)
    await rs.insert(ctx, 'sale', { region, day, amount, open, lines });
});
afterAll(() => db.close());

const run = async (ctx: Ctx, name: string, q = ''): Promise<ReportResult> => {
  const r = await runReport(rs, ctx, def, view(name), new URLSearchParams(q));
  if (Array.isArray(r)) throw new Error(r.map((i) => `${i.code} ${i.message}`).join('; '));
  return r;
};

describe('reports', () => {
  it('groups by several fields in the database, sorts by a measure, adds totals', async () => {
    const r = await run(boss, 'by_region');
    expect(r.rows).toEqual([
      { keys: ['south', '2027-02-01'], values: [2, '107.00', '53.50'] },
      { keys: ['north', '2027-01-01'], values: [2, '14.75', '7.38'] },
      { keys: [null, '2027-03-01'], values: [1, '1.00', '1.00'] },
    ]);
    expect(r.totals).toEqual([5, '122.75', '24.55']);
    expect(r.filter).toBe('open=true');
    expect(r.truncated).toBe(false);
  });

  it('applies read permissions and tenants like lists', async () => {
    const r = await run(clerk, 'by_region');
    expect(r.rows.map((x) => x.values[0])).toEqual([1, 1]);
    expect(r.totals).toEqual([2, '8.00', '4.00']);
    expect((await run(other, 'overall')).rows).toEqual([{ keys: [], values: [1, '50.00'] }]);
    await expect(
      runReport(rs, { tenantId: tenant, roles: ['nobody'] }, def, view('overall')),
    ).rejects.toMatchObject({ code: 'PE001' });
  });

  it('takes runtime filters; one on a view filter field replaces it', async () => {
    expect(reportFilter(view('by_region'), new URLSearchParams('open=false&region=north'))).toBe(
      'open=false&region=north',
    );
    const r = await run(boss, 'by_region', 'open=false');
    expect(r.rows).toEqual([{ keys: ['north', '2027-01-01'], values: [1, '999.00', '999.00'] }]);
    const narrowed = await run(boss, 'by_region', 'region=north');
    expect(narrowed.totals).toEqual([2, '14.75', '7.38']);
  });

  it('measures shares of the rows, or of those `of` names (faz-18/01)', async () => {
    const r = await run(boss, 'open_share');
    expect(r.rows).toEqual([
      { keys: ['north'], values: ['66.7', '50.0'] },
      { keys: ['south'], values: ['100.0', '100.0'] },
      { keys: [null], values: ['100.0', '0.0'] },
    ]);
    expect(r.totals).toEqual(['83.3', '60.0']);
    // No rows to take a share of: empty, not zero.
    expect((await run(boss, 'open_share', 'open=false')).rows).toEqual([
      { keys: ['north'], values: ['0.0', null] },
    ]);
    // Child rows: the share is of the rows of the table.
    expect((await run(boss, 'shares')).totals).toEqual(['80.0', '50.0', '60.0']);
  });

  it('puts select groups in the order of their options (D-214)', async () => {
    // Options: in, out, move. By text, move would come second.
    const mover: Ctx = { ...boss, tenantId: uuidv7() };
    for (const kind of ['move', null, 'out', 'in']) await rs.insert(mover, 'move', { kind });
    const moves = model.objects.find((o) => o.name === 'move')!;
    const kinds = async (name: string) => {
      const v = model.views!.find((x) => x.name === name) as ReportViewDef;
      return ((await runReport(rs, mover, moves, v)) as ReportResult).rows.map((r) => r.keys[0]);
    };
    expect(await kinds('kinds')).toEqual(['in', 'out', 'move', null]);
    expect(await kinds('kinds_down')).toEqual(['move', 'out', 'in', null]);
  });

  it('groups and sums child-table rows under the parent rules (faz-10/01)', async () => {
    const r = await run(boss, 'by_sku');
    expect(r.rows).toEqual([
      { keys: ['a'], values: [3, '10'] },
      { keys: ['b'], values: [1, '1'] },
    ]);
    expect(r.totals).toEqual([4, '11']);
    expect((await run(clerk, 'by_sku')).rows).toEqual([{ keys: ['a'], values: [1, '3'] }]);
    expect((await run(other, 'by_sku')).rows).toEqual([{ keys: ['a'], values: [1, '9'] }]);
    expect((await run(boss, 'by_sku', 'lines.qty[gte]=3&region=south')).totals).toEqual([2, '8']);
    const bad = await runReport(rs, boss, def, view('by_sku'), new URLSearchParams('lines.x=1'));
    expect(bad).toMatchObject([{ code: 'QL001' }]);
    await expect(
      rs.aggregate(boss, 'sale', { measures: [{ fn: 'sum', field: 'region.x' }] }),
    ).rejects.toMatchObject({ code: 'DA005' });
  });

  it('signs and conditions measures; a|-b groups count a row once per side (faz-10/02)', async () => {
    for (const [kind, a, b, qty] of [
      ['in', 'x', null, 10],
      ['out', null, 'x', 3],
      ['move', 'y', 'x', 4],
    ] as const)
      await rs.insert(boss, 'move', { kind, a, b, qty });
    const move = model.objects.find((o) => o.name === 'move')!;
    const bal = model.views!.find((v) => v.name === 'bal') as ReportViewDef;
    const r = await runReport(rs, boss, move, bal);
    if (Array.isArray(r)) throw new Error(JSON.stringify(r));
    expect(r.rows).toEqual([
      { keys: ['x'], values: ['3', 3, '-4', 1] },
      { keys: ['y'], values: ['4', 1, '4', 1] },
    ]);
    expect(r.totals).toEqual(['7', 4, '0', 2]);
  });

  it('refuses groups, measures and paging at run time, and bad filters', async () => {
    const r = await runReport(rs, boss, def, view('overall'), new URLSearchParams('group=region'));
    expect(r).toMatchObject([{ target: 'group', code: 'QL006' }]);
    const bad = await runReport(rs, boss, def, view('overall'), new URLSearchParams('nope=1'));
    expect(Array.isArray(bad) && bad[0]?.code).toBeTruthy();
  });
});

describe('one group across (faz-30/04)', () => {
  const v: ReportViewDef = {
    ...view('overall'),
    group_by: [{ field: 'day', by: 'month' }, { field: 'region' }],
    measures: [{ measure: 'avg:amount' }],
    columns: 'day',
    totals: true,
  };
  const sale = model.objects.find((x) => x.name === 'sale')!;

  it('answers with cells, rows, columns and the total, sorted by the row', async () => {
    const r = (await runReport(rs, boss, sale, {
      ...v,
      filter: 'open=true',
      sort: '-avg:amount',
    })) as ReportResult;
    expect(r.cross).toEqual({
      column: 0,
      rows: [
        { keys: ['south'], values: ['53.50'] },
        { keys: ['north'], values: ['7.38'] },
        { keys: [null], values: ['1.00'] },
      ],
      columns: [
        { keys: ['2027-01-01'], values: ['7.38'] },
        { keys: ['2027-02-01'], values: ['53.50'] },
        { keys: ['2027-03-01'], values: ['1.00'] },
      ],
    });
    // The keys of a cell stand in the order of the groups.
    expect(r.rows).toContainEqual({ keys: ['2027-02-01', 'south'], values: ['53.50'] });
    expect(r.truncated).toBe(false);
    const empty = (await runReport(rs, other, sale, {
      ...v,
      filter: 'open=false',
    })) as ReportResult;
    expect(empty.cross).toEqual({ column: 0, rows: [], columns: [] });
  });

  it('shows whole rows only when there are too many cells', async () => {
    const asked: string[] = [];
    const many = {
      aggregate: (_: Ctx, __: string, q: { groups?: { field: string }[]; limit?: number }) => {
        const g = (q.groups ?? []).map((x) => x.field).join();
        asked.push(g);
        const rows = Array.from({ length: 3 }, (_, i) => `r${i}`);
        const days = Array.from({ length: CROSS_CELLS / 2 - 10 }, (_, i) => `d${i}`);
        const keys =
          g === 'region,day'
            ? rows.flatMap((r) => days.map((d) => [r, d]))
            : (g === 'region' ? rows : g === 'day' ? days : ['']).map((k) => [k]);
        return Promise.resolve(
          keys.slice(0, q.limit).map((k) => ({ key: k[0]!, keys: k, values: ['1'] })),
        );
      },
    } as unknown as RecordService;
    const r = (await runReport(many, boss, sale, v)) as ReportResult;
    expect(asked).toContain('region,day');
    expect(r.truncated).toBe(true);
    expect(r.cross!.rows.map((x) => x.keys[0])).toEqual(['r0', 'r1']);
    expect(r.rows).toHaveLength(CROSS_CELLS - 20);
  });
});
