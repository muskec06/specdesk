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
  it('takes a pair of groups and the parts of a date (D-320)', async () => {
    const cells = async (query: string) =>
      (await agg(boss, query)).map((r) => `${r.keys!.join('/')} ${String(r.values[0])}`);
    // 3 January 2027 is a Sunday; every record is at half past eleven at night, UTC.
    expect(await cells('group=at&by=weekday&_across=at:hour')).toEqual([
      '1/23 2',
      '3/23 1',
      '7/23 2',
    ]);
    expect(await cells('group=region&_across=day:weekday&avg=amount')).toContain('north/7 10.50');
    const codes = (query: string) => {
      const q = parseAggregate(def, new URLSearchParams(query));
      return Array.isArray(q) ? q.map((x) => `${x.target} ${x.message}`) : [];
    };
    expect(codes('_across=region')).toEqual(['_across _across needs group=<field>']);
    expect(codes('group=region&_across=nope')).toEqual(["_across unknown field 'nope'"]);
    expect(codes('group=region&_across=day:hour')).toEqual(["_across no unit 'hour' of a date"]);
    expect(codes('group=day&by=hour')).toEqual(["by 'day' is not a datetime field"]);
    expect(codes('group=region&_across=day:month&_top=3')).toEqual([
      '_across _across goes without _stack and _top',
    ]);
  });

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
      new URLSearchParams('group=note&by=minute&sum=region&limit=5&regoin=x'),
    );
    expect(
      Array.isArray(issues) && issues.map((i) => `${i.target} ${i.code} ${i.message}`),
    ).toEqual([
      'group QL006 cannot group by a longtext field',
      "by QL006 unknown unit 'minute'",
      "sum QL006 'region' is not a number field",
      "limit QL006 'limit' does not apply here",
      "regoin QL001 unknown field 'regoin'",
    ]);
  });

  it('says what each group is made of (faz-31/06a)', async () => {
    expect(await agg(boss, 'group=day&by=month&_stack=region&sum=amount&count')).toEqual([
      { key: '2027-01-01', stack: 'north', values: ['14.75', 2] },
      { key: '2027-02-01', stack: 'south', values: ['107.00', 2] },
      { key: '2027-03-01', stack: null, values: ['1.00', 1] },
    ]);
    // The rights are those of every list.
    expect(await agg(clerk, 'group=day&by=year&_stack=region&count')).toEqual([
      { key: '2027-01-01', stack: 'south', values: [1] },
      { key: '2027-01-01', stack: null, values: [1] },
    ]);
    const no = async (q: string) => (async () => agg(boss, q))().catch((e: Error) => e.message);
    expect(await no('_stack=region&count')).toBe('_stack QL006 _stack needs group=<field>');
    expect(await no('group=day&_stack=nope')).toContain("_stack QL006 unknown field 'nope'");
    expect(await no('group=day&_stack=region&avg=amount')).toBe(
      '_stack QL006 only count and sum have parts that add up',
    );
  });

  it('puts the small parts of a stack together, the same in every group', async () => {
    const own: Ctx = { ...boss, tenantId: uuidv7() };
    // Region c1 has 1, c9 has 9; in north and south alike.
    const parts = Array.from({ length: 9 }, (_, i) => i + 1);
    for (const region of ['north', 'south'])
      for (const n of parts)
        await rs.insert(own, 'sale', { region, day: `2027-05-0${n}`, amount: String(n) });
    const nine = await agg(own, 'group=region&_stack=day&sum=amount');
    expect(
      nine.filter((r) => r.key === 'south').map((r) => [r.stack, r.rest, r.values[0]]),
    ).toEqual([
      ...[9, 8, 7, 6, 5, 4, 3].map((n) => [`2027-05-0${n}`, undefined, `${n}.00`]),
      [null, true, '3.00'],
    ]);
    expect(nine).toHaveLength(16);
    // Eight have a place of their own each.
    const eight = await agg(own, 'group=region&_stack=day&sum=amount&day[ne]=2027-05-01');
    expect(eight.some((r) => r.rest)).toBe(false);
    expect(eight).toHaveLength(16);
  });

  it('ranks the groups and puts the small ones together (faz-31/06c)', async () => {
    const own: Ctx = { ...boss, tenantId: uuidv7() };
    const put = (region: string | null, day: string, amount: string) =>
      rs.insert(own, 'sale', { region, day, amount });
    await put('north', '2027-01-05', '5');
    await put('north', '2027-02-05', '4');
    await put('south', '2027-01-05', '20.10');
    await put(null, '2027-01-05', '10.20');
    await put('north', '2027-03-05', '0.30');
    expect(await agg(own, 'group=region&_top=1&sum=amount&count')).toEqual([
      { key: 'south', values: ['20.10', 1] },
      { key: null, others: true, values: ['19.50', 4] },
    ]);
    // A record without a value is a group like others; nothing is left over here.
    expect(await agg(own, 'group=region&_top=3&sum=amount')).toEqual([
      { key: 'south', values: ['20.10'] },
      { key: null, values: ['10.20'] },
      { key: 'north', values: ['9.30'] },
    ]);
    // Averages of many groups say nothing together.
    expect(await agg(own, 'group=region&_top=1&avg=amount')).toHaveLength(1);
    expect(await agg(own, 'group=region&_stack=day&_top=2&sum=amount')).toEqual([
      { key: 'south', stack: '2027-01-05', values: ['20.10'] },
      { key: null, stack: '2027-01-05', values: ['10.20'] },
      ...[
        ['2027-01-05', '5.00'],
        ['2027-02-05', '4.00'],
        ['2027-03-05', '0.30'],
      ].map(([stack, v]) => ({ key: null, others: true, stack, values: [v] })),
    ]);
    const no = async (q: string) => (async () => agg(own, q))().catch((e: Error) => e.message);
    expect(await no('_top=3&count')).toBe('_top QL006 _top needs group=<field>');
    expect(await no('group=region&_top=0')).toBe("_top QL006 '0' is no number from 1 to 50");
  });
});
