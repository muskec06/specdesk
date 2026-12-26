// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { parseAggregate } from './aggregate.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { uuidv7 } from './uuid.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: agg\nroles: [boss, clerk]\n' },
  {
    path: 'objects/sale.yaml',
    text: `object: sale
fields:
  region: { type: select, options: [north, south] }
  day: date
  at: datetime
  amount: { type: decimal, precision: 12, scale: 2 }
  note: longtext
permissions:
  boss: all
  clerk: { ops: all, only: own }
`,
  },
]).model!;
const def = model.objects[0]!;

let db: Db;
let rs: RecordService;
const tenant = uuidv7();
const boss: Ctx = { tenantId: tenant, userId: uuidv7(), roles: ['boss'] };
const clerk: Ctx = { tenantId: tenant, userId: uuidv7(), roles: ['clerk'] };

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  rs = createRecordService(db, model);
  const rows: [Ctx, string | null, string, string][] = [
    [boss, 'north', '2027-01-03', '10.50'],
    [boss, 'north', '2027-01-20', '4.25'],
    [boss, 'south', '2027-02-01', '100'],
    [clerk, 'south', '2027-02-14', '7'],
    [clerk, null, '2027-03-01', '1'],
  ];
  for (const [ctx, region, day, amount] of rows)
    await rs.insert(ctx, 'sale', { region, day, at: `${day}T23:30:00Z`, amount });
});
afterAll(() => db.close());

const agg = (ctx: Ctx, q: string) => {
  const p = parseAggregate(def, new URLSearchParams(q));
  if (Array.isArray(p))
    throw new Error(p.map((i) => `${i.target} ${i.code} ${i.message}`).join('; '));
  return rs.aggregate(ctx, 'sale', p);
};

describe('aggregate', () => {
  it('counts and sums per group, empty group last', async () => {
    expect(await agg(boss, 'group=region&count&sum=amount&avg=amount')).toEqual([
      { key: 'north', values: [2, '14.75', '7.38'] },
      { key: 'south', values: [2, '107.00', '53.50'] },
      { key: null, values: [1, '1.00', '1.00'] },
    ]);
  });

  it('groups dates by unit in UTC and totals without a group', async () => {
    expect(await agg(boss, 'group=day&by=month&count')).toEqual([
      { key: '2027-01-01', values: [2] },
      { key: '2027-02-01', values: [2] },
      { key: '2027-03-01', values: [1] },
    ]);
    expect((await agg(boss, 'group=at&by=day&count'))[0]).toEqual({
      key: '2027-01-03',
      values: [1],
    });
    expect(await agg(boss, 'max=amount&day[gte]=2027-02-01')).toEqual([
      { key: null, values: ['100.00'] },
    ]);
  });

  it('applies own-row permissions and gives zero for no rows', async () => {
    expect(await agg(clerk, 'count&sum=amount')).toEqual([{ key: null, values: [2, '8.00'] }]);
    expect(await agg(boss, 'count&sum=amount&region=north&day[lt]=2000-01-01')).toEqual([
      { key: null, values: [0, null] },
    ]);
    expect(await agg(boss, 'group=region&count&day[lt]=2000-01-01')).toEqual([]);
  });

  it('takes no group over more than two links (faz-29/05)', () => {
    const long = `group=${'part_of.'.repeat(1000)}name`;
    expect(parseAggregate(def, new URLSearchParams(long), {}, [def])).toMatchObject([
      { target: 'group', code: 'QL006', message: expect.stringMatching(/more than 2 links$/) },
    ]);
  });

  it('reports bad parameters', () => {
    const issues = parseAggregate(
      def,
      new URLSearchParams('group=note&by=hour&sum=region&limit=5&regoin=x'),
    );
    expect(
      Array.isArray(issues) && issues.map((i) => `${i.target} ${i.code} ${i.message}`),
    ).toEqual([
      'group QL006 cannot group by a longtext field',
      "by QL006 unknown unit 'hour'",
      "sum QL006 'region' is not a number field",
      "limit QL006 'limit' does not apply here",
      "regoin QL001 unknown field 'regoin'",
    ]);
  });
});
