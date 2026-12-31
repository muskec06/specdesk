// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { parseAggregate } from './aggregate.js';
import { formatQueryIssue, parseQuery, QUERY_CODES, type ListQuery } from './query.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { sampleData } from './sample.js';
import { uuidv7 } from './uuid.js';

const TASK = `object: task
fields:
  title: text
  qty: int
  price: money
  done: bool
  due: date
  status: { type: select, options: [open, closed] }
  owner: { type: link, to: task }
  lines: { type: table, fields: { t: text } }
`;

const m: SpecModel = loadSpec([
  { path: 'app.yaml', text: 'app: ql\ncurrency: EUR\n' },
  { path: 'objects/task.yaml', text: TASK },
]).model!;
const task = m.objects[0]!;
const ID = '0190a5d6-4e3f-7c2b-9a1d-1234567890ab';

const parse = (qs: string): ListQuery | string[] => {
  const r = parseQuery(task, new URLSearchParams(qs));
  return Array.isArray(r) ? r.map((i) => formatQueryIssue(i).replace('\n  hint: ', ' | ')) : r;
};

describe('parseQuery', () => {
  it.each<[string, ListQuery]>([
    ['', {}],
    ['title=Bolts', { where: [{ field: 'title', op: 'eq', value: 'Bolts' }] }],
    [
      'qty[gte]=2&qty[lt]=10',
      {
        where: [
          { field: 'qty', op: 'gte', value: 2 },
          { field: 'qty', op: 'lt', value: 10 },
        ],
      },
    ],
    ['price[gt]=12.50', { where: [{ field: 'price', op: 'gt', value: '12.50' }] }],
    ['done=true', { where: [{ field: 'done', op: 'eq', value: true }] }],
    ['due[lte]=2027-01-31', { where: [{ field: 'due', op: 'lte', value: '2027-01-31' }] }],
    [
      'status[in]=open,closed',
      {
        where: [{ field: 'status', op: 'in', value: ['open', 'closed'] }],
      },
    ],
    ['owner[null]=true', { where: [{ field: 'owner', op: 'null', value: true }] }],
    [`owner=${ID}`, { where: [{ field: 'owner', op: 'eq', value: ID }] }],
    ['title[like]=bo*', { where: [{ field: 'title', op: 'like', value: 'bo*' }] }],
    [
      'created_at[gt]=2026-01-01T10:00:00%2B02:00',
      {
        where: [{ field: 'created_at', op: 'gt', value: '2026-01-01T08:00:00.000Z' }],
      },
    ],
    [
      'sort=-due,title&limit=10&offset=20',
      {
        sort: [
          { field: 'due', dir: 'desc' },
          { field: 'title', dir: 'asc' },
        ],
        limit: 10,
        offset: 20,
      },
    ],
  ])('%s', (qs, expected) => {
    expect(parse(qs)).toEqual(expected);
  });

  it('reports every issue with a hint', () => {
    expect(
      parse(
        'titel=x&qty[gtt]=1&qty=abc&done[gt]=true&qty[like]=1&status=done&lines=1&sort=-dew&limit=900&offset=-1&owner[null]=yes&due=2027-13-45',
      ),
    ).toEqual([
      "titel QL001 unknown field 'titel' | did you mean 'title'?",
      "qty[gtt] QL002 unknown operator 'gtt' | did you mean 'gt'?",
      "qty QL004 'abc' is not valid for qty | expected an integer",
      "done[gt] QL003 gt is not allowed on bool field 'done' | use eq or ne",
      "qty[like] QL003 like is not allowed on int field 'qty' | like works on text fields only",
      "status QL004 'done' is not valid for status | options: open, closed",
      "lines QL001 unknown field 'lines' | filter and sort on fields listed by 'specdesk schema'",
      "sort QL001 unknown field 'dew' | filter and sort on fields listed by 'specdesk schema'",
      "limit QL005 invalid limit '900' | limit 1..500, offset >= 0",
      "offset QL005 invalid offset '-1' | limit 1..500, offset >= 0",
      "owner[null] QL004 'yes' is not valid for [null] | use true or false",
      "due QL004 '2027-13-45' is not valid for due | expected a date YYYY-MM-DD, or $today, $today-7d, $today+2w; first days: $week, $month, $quarter, $year, $month-1",
    ]);
  });

  it('turns q= into one search condition over the search fields', () => {
    expect(parse('q=%20big%20%20bolt%20')).toEqual({
      where: [{ field: '$q', op: 'search', value: ['big', 'bolt'], fields: ['title'] }],
    });
    expect(parse(`q=${'x'.repeat(101)}`)).toEqual([
      'q QL004 a word in q is longer than 100 characters | ' + QUERY_CODES.QL004.hint,
    ]);
    const bare = loadSpec([
      { path: 'app.yaml', text: 'app: ql\n' },
      { path: 'objects/n.yaml', text: 'object: n\nfields:\n  qty: int\n' },
    ]).model!.objects[0]!;
    const r = parseQuery(bare, new URLSearchParams('q=a'));
    expect(Array.isArray(r) && formatQueryIssue(r[0]!)).toBe(
      "q QL007 n has no fields to search\n  hint: add 'search: [fields]' to the object",
    );
  });

  it('accepts a plain record of params, repeated values included', () => {
    expect(parseQuery(task, { qty: ['1', '2'] })).toEqual({
      where: [
        { field: 'qty', op: 'eq', value: 1 },
        { field: 'qty', op: 'eq', value: 2 },
      ],
    });
  });
});

describe('list with conditions', () => {
  const T: Ctx = { tenantId: uuidv7() };
  let db: Db;
  let svc: RecordService;
  const names = async (qs: string): Promise<string[]> => {
    const q = parseQuery(task, new URLSearchParams(qs));
    if (Array.isArray(q)) throw new Error(q.map(formatQueryIssue).join('\n'));
    return (await svc.list(T, 'task', q)).rows.map((r) => r['title'] as string);
  };

  beforeAll(async () => {
    db = await testDb();
    await applyMigration(db, toPhysical(m));
    svc = createRecordService(db, m);
    const rows = [
      { title: 'Bolts', qty: 5, price: '1.50', done: false, due: '2027-01-10', status: 'open' },
      {
        title: 'Nuts 50%',
        qty: 10,
        price: '0.20',
        done: true,
        due: '2027-02-01',
        status: 'closed',
      },
      { title: 'Big bolts', qty: 1, price: '9.99', done: false, status: 'open' },
      { title: 'Washers', qty: 10, done: true, due: '2027-01-10' },
    ];
    for (const r of rows) await svc.insert(T, 'task', r);
  });
  afterAll(() => db.close());

  it.each([
    ['qty[gte]=5&sort=title', ['Bolts', 'Nuts 50%', 'Washers']],
    ['qty=10&sort=-title', ['Washers', 'Nuts 50%']],
    ['qty[ne]=10&sort=qty', ['Big bolts', 'Bolts']],
    ['price[gt]=1&sort=price', ['Bolts', 'Big bolts']],
    ['done=false&sort=title', ['Big bolts', 'Bolts']],
    ['due[lt]=2027-02-01&sort=title', ['Bolts', 'Washers']],
    ['due[null]=true', ['Big bolts']],
    ['status[null]=false&status[ne]=closed&sort=title', ['Big bolts', 'Bolts']],
    ['status[in]=open,closed&sort=title', ['Big bolts', 'Bolts', 'Nuts 50%']],
    ['qty[in]=1,5&sort=-qty', ['Bolts', 'Big bolts']],
    ['price[in]=0.20,9.99&sort=title', ['Big bolts', 'Nuts 50%']],
    ['title[like]=BOLT&sort=title', ['Big bolts', 'Bolts']],
    ['title[like]=bolt*', ['Bolts']],
    ['title[like]=50%', ['Nuts 50%']],
    ['sort=-due,title', ['Nuts 50%', 'Bolts', 'Washers', 'Big bolts']],
    ['sort=qty,-title&limit=2&offset=1', ['Bolts', 'Washers']],
    // A select by the order of its options (open, closed), empty last (D-214).
    ['sort=status,title', ['Big bolts', 'Bolts', 'Nuts 50%', 'Washers']],
    ['sort=-status,title', ['Nuts 50%', 'Big bolts', 'Bolts', 'Washers']],
    // q= (faz-16/01): every word, no case; title starts > contains unless sorted.
    ['q=bolt', ['Bolts', 'Big bolts']],
    ['q=BOLT&sort=title', ['Big bolts', 'Bolts']],
    ['q=big%20BOL', ['Big bolts']],
    ['q=50%25', ['Nuts 50%']],
    ['q=bolt&status=open&qty[gt]=1', ['Bolts']],
    ['q=%20%20&sort=title', ['Big bolts', 'Bolts', 'Nuts 50%', 'Washers']],
    ['q=bolt%20washer', []],
  ])('%s', async (qs, expected) => {
    expect(await names(qs)).toEqual(expected);
  });

  it('applies q= to aggregates', async () => {
    const q = parseAggregate(task, new URLSearchParams('q=bolt&count&sum=qty'));
    if (Array.isArray(q)) throw new Error('bad');
    expect(await svc.aggregate(T, 'task', q)).toEqual([{ key: null, values: [2, '6'] }]);
  });

  it('searches the fields the spec lists, select values included', async () => {
    const m2 = loadSpec([
      { path: 'app.yaml', text: 'app: ql\ncurrency: EUR\n' },
      { path: 'objects/task.yaml', text: TASK + 'search: [status]\n' },
    ]).model!;
    const q = parseQuery(m2.objects[0]!, new URLSearchParams('q=clos'));
    if (Array.isArray(q)) throw new Error('bad');
    const rows = (await createRecordService(db, m2).list(T, 'task', q)).rows;
    expect(rows.map((r) => r['title'])).toEqual(['Nuts 50%']);
  });

  it('checks fields given directly to the service', async () => {
    await expect(
      svc.list(T, 'task', { where: [{ field: 'tenant_id', op: 'eq', value: 'x' }] }),
    ).rejects.toThrow("task.tenant_id DA005 cannot filter on 'tenant_id'");
    await expect(svc.list(T, 'task', { sort: [{ field: 'lines' }] })).rejects.toThrow('DA005');
  });
});

describe('link filters on a field of the record (faz-17/04a)', () => {
  const files = [
    { path: 'app.yaml', text: 'app: lf\n' },
    { path: 'objects/firm.yaml', text: 'object: firm\nfields:\n  name: text\n' },
    {
      path: 'objects/person.yaml',
      text: 'object: person\nfields:\n  name: text\n  firm: { type: link, to: firm }\n',
    },
    {
      path: 'objects/visit.yaml',
      text: `object: visit
fields:
  person: { type: link, to: person, filter: 'firm={firm}' }
  firm: { type: link, to: firm }
  note: text
  guests:
    type: table
    fields:
      who: { type: link, to: person, filter: 'firm={firm}' }
      stand_in: { type: link, to: person, filter: 'id[ne]={who}' }
`,
    },
  ];
  it('applies to child rows, to later changes of the field, and to sample data', async () => {
    const r = loadSpec(files);
    expect(r.diagnostics).toEqual([]);
    const db = await testDb();
    try {
      await applyMigration(db, toPhysical(r.model!));
      const svc = createRecordService(db, r.model!);
      const ctx: Ctx = { tenantId: uuidv7(), userId: uuidv7() };
      const f1 = await svc.insert(ctx, 'firm', { name: 'F1' });
      const f2 = await svc.insert(ctx, 'firm', { name: 'F2' });
      const ann = await svc.insert(ctx, 'person', { name: 'Ann', firm: f1.id });
      const bob = await svc.insert(ctx, 'person', { name: 'Bob', firm: f2.id });
      const targets = (p: Promise<unknown>) =>
        p.then(
          () => [],
          (e: { issues: { target: string; code: string }[] }) =>
            e.issues.map((i) => `${i.target} ${i.code}`),
        );
      const guests = [{ who: ann.id, stand_in: bob.id }];
      expect(await targets(svc.insert(ctx, 'visit', { firm: f2.id, guests }))).toEqual([
        'visit.guests[0].who DV013',
      ]);
      const twice = [{ who: ann.id, stand_in: ann.id }];
      expect(await targets(svc.insert(ctx, 'visit', { firm: f1.id, guests: twice }))).toEqual([
        'visit.guests[0].stand_in DV013',
      ]);
      // Without a firm any person fits; setting one later checks the stored links.
      const v = await svc.insert(ctx, 'visit', { person: ann.id, guests });
      const set = (firm: string) => svc.update(ctx, 'visit', v.id, { version: 1, firm });
      expect(await targets(set(f2.id))).toEqual([
        'visit.person DV013',
        'visit.guests[0].who DV013',
      ]);
      expect((await set(f1.id)).version).toBe(2);
      // An unrelated change does not look at them again.
      await svc.update(ctx, 'person', ann.id, { version: 1, firm: f2.id });
      const note = await svc.update(ctx, 'visit', v.id, { version: 2, note: 'x', firm: f1.id });
      expect(note.version).toBe(3);
      const sample = await sampleData(svc, r.model!, { ...ctx, tenantId: uuidv7() });
      expect(sample.get('visit')).toHaveLength(5);
    } finally {
      await db.close();
    }
  });
});

describe('dynamic values', () => {
  it('says how a link is asked for by name', () => {
    const { objects } = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/firm.yaml',
        text: 'object: firm\ntitle_field: name\nfields:\n  name: text\n',
      },
      {
        path: 'objects/lease.yaml',
        text: 'object: lease\nfields: { firm: { type: link, to: firm } }\n',
      },
      {
        path: 'objects/rent.yaml',
        text: 'object: rent\nfields: { lease: { type: link, to: lease }, firm: { type: link, to: firm } }\n',
      },
    ]).model!;
    const rent = objects.find((o) => o.name === 'rent')!;
    const hint = (qs: string) => {
      const q = parseQuery(rent, new URLSearchParams(qs), {}, objects);
      return Array.isArray(q) ? q[0]!.hint : 'fine';
    };
    const by = 'a link takes an id; by name: ';
    expect(hint('firm=Ann Lee')).toBe(`${by}firm.name=Ann Lee`);
    expect(hint('firm[ne]=B%26B')).toBe(`${by}firm.name[ne]=B%26B`);
    expect(hint('lease.firm=Ann')).toBe(`${by}lease.firm.name=Ann`);
    expect(hint('lease=L-1')).toBe('a link takes the id of the lease');
    expect(hint('firm.name=Ann Lee')).toBe('fine');
  });

  it('resolve in queries and aggregates', () => {
    const now = new Date('2027-01-15T09:30:00Z');
    const p = () => new URLSearchParams('created_by=$user&due[lte]=$today+7d');
    const where = [
      { field: 'created_by', op: 'eq', value: ID },
      { field: 'due', op: 'lte', value: '2027-01-22' },
    ];
    expect(parseQuery(task, p(), { userId: ID, now })).toEqual({ where });
    expect(parseAggregate(task, p(), { userId: ID, now })).toMatchObject({ where });
    expect(parseQuery(task, { owner: '$user' })).toMatchObject([{ code: 'QL004' }]);
  });
});
