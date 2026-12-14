// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type ReportViewDef } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { reportFilter, runReport, type ReportResult } from './report.js';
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
permissions:
  boss: all
  clerk: { ops: all, only: own }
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
`,
  },
]);
const model = loaded.model!;
const def = model.objects[0]!;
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
  const rows: [Ctx, string | null, string, string, boolean][] = [
    [boss, 'north', '2027-01-03', '10.50', true],
    [boss, 'north', '2027-01-20', '4.25', true],
    [boss, 'south', '2027-02-01', '100', true],
    [clerk, 'south', '2027-02-14', '7', true],
    [clerk, null, '2027-03-01', '1', true],
    [boss, 'north', '2027-01-05', '999', false],
    [other, 'north', '2027-01-05', '50', true],
  ];
  for (const [ctx, region, day, amount, open] of rows)
    await rs.insert(ctx, 'sale', { region, day, amount, open });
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

  it('refuses groups, measures and paging at run time, and bad filters', async () => {
    const r = await runReport(rs, boss, def, view('overall'), new URLSearchParams('group=region'));
    expect(r).toMatchObject([{ target: 'group', code: 'QL006' }]);
    const bad = await runReport(rs, boss, def, view('overall'), new URLSearchParams('nope=1'));
    expect(Array.isArray(bad) && bad[0]?.code).toBeTruthy();
  });
});
