// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Filters over links, as each role may read them, and where charts lead with them (D-355, D-362). */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  parseQuery,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { farFilterFields, parseFilters } from '../model/filters.js';
import { loadReportView } from '../model/report.js';
import { createRecordSource } from './record-source.js';

const files = (views: string, home = '') => [
  { path: 'app.yaml', text: 'app: ff\nroles: [office, some, none]\ntimezone: Europe/Istanbul\n' },
  {
    path: 'objects/site.yaml',
    text: 'object: site\ntitle_field: name\nfields:\n  name: text\npermissions: { office: all, some: all, none: all }\n',
  },
  {
    path: 'objects/machine.yaml',
    text: `object: machine
title_field: name
fields:
  name: text
  hall: { type: select, options: [north, south] }
  site: { type: link, to: site }
  power: int
  since: datetime
  tags: { type: multiselect, options: [old, loud] }
  secret: { type: text, read: [office] }
  open: bool
permissions: { office: all, some: { ops: [read], where: open=true } }
`,
  },
  {
    path: 'objects/fault.yaml',
    text: `object: fault
fields:
  title: text
  machine: { type: link, to: machine }
  at: { type: datetime }
  state: { type: select, options: [new, done], default: new, readonly: true }
  cost: int
  parts: { type: table, fields: { part: text, n: int } }
workflow: { field: state, transitions: { finish: { from: new, to: done, roles: [office, some, none] } } }
permissions: { office: all, some: all, none: all }
`,
  },
  { path: 'views/fault.yaml', text: `object: fault\nviews:\n${views}` },
  ...(home ? [{ path: 'views/_app.yaml', text: home }] : []),
];

const VIEWS = `  list: { type: list, columns: [title, machine.hall, machine.site, machine.site.name], group_by: machine.power }
  north: { type: list, filter: machine.hall=north }
  board: { type: kanban, group_by: state, card: [machine.since], filter: 'machine.hall[ne]=south' }
  hidden: { type: list, filter: machine.secret=x }
  halls: { type: report, group_by: [machine.hall], measures: [count, 'sum:cost'], chart: bar }
  months: { type: report, group_by: ['machine.since:month', state], measures: [count] }
  sites: { type: report, group_by: [machine.site.name], measures: [count] }
  halls_sites: { type: report, group_by: [machine.site.name, machine.hall], measures: [count] }
  parts: { type: report, group_by: [parts.part], measures: ['sum:parts.n'], filter: machine.hall=north }
`;
const HOME = `pages:
  home:
    type: dashboard
    blocks:
      - chart: { object: fault, chart: bar, group: machine.hall }
      - kpi: { object: fault, measure: count }
      - chart: { object: fault, chart: heat, group: machine.hall, stack: 'at:weekday' }
      - chart: { object: fault, chart: heat, group: machine.hall, stack: 'machine.since:weekday' }
      - chart: { object: fault, chart: funnel, filter: machine.hall=north }
      - list: { object: fault, filter: machine.hall=north }
      - chart: { object: fault, chart: bar, group: machine.site.name }
`;

const model: SpecModel = (() => {
  const r = loadSpec(files(VIEWS, HOME));
  expect(r.diagnostics).toEqual([]);
  return r.model!;
})();

let db: Db;
let tenantId: string;
let svc: ReturnType<typeof createRecordService>;
const as = (role: string): Ctx => ({ tenantId, roles: [role] });
const source = (role: string) => createRecordSource(db, modelFor(model, [role]), as(role));

beforeAll(async () => {
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  tenantId = (await pf.createTenant('T')).id;
  svc = createRecordService(db, model);
  const add = async (object: string, doc: object) =>
    (await svc.insert(as('office'), object, { ...doc })).id;
  const site = await add('site', { name: 'Bonn' });
  const machine = (name: string, more: object) => add('machine', { name, open: true, ...more });
  const m1 = await machine('M1', {
    hall: 'north',
    site,
    power: 5,
    // Still January in UTC, February in Istanbul.
    since: '2027-01-31T22:30:00Z',
    tags: ['old'],
    secret: 'x',
  });
  const m2 = await machine('M2', { hall: 'south', power: 50, since: '2027-01-10T08:00:00Z' });
  const m3 = await machine('M3', { hall: 'north', open: false });
  const m4 = await machine('M4', {});
  const gone = await machine('M5', { hall: 'north' });
  for (const [title, m, state] of [
    ['a', m1, 'new'],
    ['b', m1, 'done'],
    ['c', m2, 'new'],
    ['d', m3, 'new'],
    ['e', m4, 'new'],
    ['f', undefined, 'new'],
    ['g', gone, 'new'],
  ] as const) {
    const { id, version } = await svc.insert(as('office'), 'fault', {
      title,
      cost: 1,
      at: '2027-03-01T09:00:00Z',
      parts: [{ part: 'belt', n: 2 }],
      ...(m ? { machine: m } : {}),
    });
    if (state === 'done') await svc.transition(as('office'), 'fault', id, 'finish', version);
  }
  await svc.remove(as('office'), 'machine', gone, 1);
});
afterAll(() => db.close());

const titles = async (role: string, query: string) =>
  (await source(role).list('fault', `${query}&sort=title`)).rows.map((r) => r['title']).join('');
const total = async (role: string, href: string) => {
  expect(href.startsWith('/fault?')).toBe(true);
  return (await source(role).list('fault', href.slice('/fault'.length))).total;
};

describe('lists', () => {
  it.each([
    ['machine.hall=north', 'abd'],
    // A link that is not set, or leads to a deleted record, is empty like a field without a value.
    ['machine.hall[ne]=north', 'cefg'],
    ['machine.hall[null]=true', 'efg'],
    ['machine.hall[null]=false', 'abcd'],
    ['machine.hall[in]=north,south', 'abcd'],
    ['machine.name[like]=m*', 'abcde'],
    ['machine.power[gte]=6', 'c'],
    ['machine.since=2027-02-01', 'ab'],
    ['machine.since[ne]=2027-02-01', 'cdefg'],
    ['machine.since[weekday]=1', 'ab'],
    ['machine.tags[has]=old,loud', 'ab'],
    ['machine.site.name=Bonn', 'ab'],
    ['machine.site.name[ne]=Bonn', 'cdefg'],
    ['machine.site.name[null]=true', 'cdefg'],
    ['machine.site.name[like]=b*&state=new', 'a'],
    ['machine.open=false', 'd'],
    ['machine.hall=north&machine.power=5&state=new', 'a'],
    ['machine.hall=north&_group=machine.hall&_totals=cost', 'abd'],
  ])('%s', async (query, want) => {
    expect(await titles('office', query)).toBe(want);
  });

  it('asks as the reader: what they may not read is as empty as no link', async () => {
    expect(await titles('some', 'machine.hall=north')).toBe('ab');
    expect(await titles('some', 'machine.hall[null]=true')).toBe('defg');
    expect(await titles('some', 'machine.hall[ne]=north')).toBe('cdefg');
    expect(await titles('none', 'machine.hall=north')).toBe('');
    expect(await titles('none', 'machine.hall[null]=true')).toBe('abcdefg');
    // A key for faults only does not reach the machines.
    const key: Ctx = { ...as('office'), limits: { read: ['fault'] } };
    const q = parseQuery(
      model.objects.find((o) => o.name === 'fault')!,
      { 'machine.hall': 'north' },
      {},
      model.objects,
    );
    expect(Array.isArray(q) ? q : (await svc.list(key, 'fault', q)).total).toBe(0);
    // Another organisation has none of them.
    const other = (await createPlatform(db).createTenant('U')).id;
    expect(
      Array.isArray(q) ? q : (await svc.list({ ...key, tenantId: other }, 'fault', q)).total,
    ).toBe(0);
  });

  it('a field that is not there and one the role may not read are the same', async () => {
    const said = async (role: string, field: string) =>
      source(role)
        .list('fault', `${field}=x`)
        .then(
          () => 'fine',
          (e: { message: string }) => e.message.replaceAll(field, '?'),
        );
    expect(await said('office', 'machine.secret')).toBe('fine');
    expect(await said('some', 'machine.secret')).toBe(await said('some', 'machine.sekret'));
    expect(await said('office', 'machine.site.name')).toBe('fine');
    expect(await said('office', 'machine.site.nam')).toContain('QL001');
    expect(await said('office', 'machine.site.name.x')).toContain('QL001');
    expect(await said('office', 'machine.id')).toContain('QL001');
    // Not even when the condition comes past the reading of the address.
    await expect(
      svc.list(as('some'), 'fault', { filter: { 'machine.secret': 'x' } }),
    ).rejects.toThrow(/cannot filter/);
    await expect(
      svc.aggregate(as('some'), 'fault', {
        measures: [{ fn: 'count' }],
        where: [{ field: 'machine.secret', op: 'eq', value: 'x' }],
      }),
    ).rejects.toThrow(/cannot filter/);
  });

  it('knows no state a linked record once had', async () => {
    await expect(source('office').list('fault', 'machine.hall[was]=north')).rejects.toThrow(
      /QL003/,
    );
  });
});

describe('views', () => {
  it('a view that filters by what a role may not read is not theirs', () => {
    const names = (role: string) => modelFor(model, [role]).views!.map((v) => v.name);
    expect(names('office')).toContain('hidden');
    expect(names('some')).not.toContain('hidden');
    expect(names('some')).toContain('north');
  });

  it('a report over child rows takes one, and each row leads to its records', async () => {
    const o = { lang: 'en' as const, roles: ['office'] };
    const load = (role: string, view: string, query = '') =>
      loadReportView(source(role), modelFor(model, [role]), 'fault', view, query, {
        ...o,
        roles: [role],
      });
    expect((await load('office', 'parts')).rows.map((r) => r.cells)).toEqual([['belt', '6']]);
    for (const role of ['office', 'some', 'none'])
      for (const view of ['halls', 'months', 'sites', 'halls_sites']) {
        const vm = await load(role, view, 'machine.hall[ne]=south');
        expect(vm.rows.length).toBeGreaterThan(0);
        for (const r of vm.rows)
          expect([view, r.cells, await total(role, r.href!)]).toEqual([
            view,
            r.cells,
            Number(r.cells.at(view === 'halls' ? 1 : -1)),
          ]);
      }
  });

  it('a bar and a cell of a page lead to exactly their records', async () => {
    const page = model.pages!.find((p) => p.name === 'home')!;
    for (const role of ['office', 'some', 'none']) {
      const m = modelFor(model, [role]);
      const load = (query = '') =>
        loadDashboard(source(role), m, page, { lang: 'en', roles: [role] }, query);
      const [bars, , heat, own, funnel, list, far] = (await load()).blocks;
      if (bars?.kind !== 'chart' || list?.kind !== 'list' || funnel?.kind !== 'chart')
        throw new Error('blocks');
      expect(bars.picks).toBe('fault.machine.hall');
      // Over two links too (faz-37/04).
      if (far?.kind !== 'chart') throw new Error('far');
      expect(far.picks).toBe('fault.machine.site.name');
      const points = [bars, far].flatMap((c) => c.points.map((p) => ({ ...p, of: c.picks! })));
      for (const p of points) {
        const query = `_pick=${p.of}${p.key === null ? '' : `:${p.key}`}`;
        const picked = await load(query);
        expect([p.label, await total(role, picked.pick!.href)]).toEqual([p.label, p.value]);
        const kpi = picked.blocks[1];
        expect(kpi?.kind === 'kpi' && kpi.value).toBe(String(p.value));
      }
      for (const h of [heat, own]) {
        if (h?.kind !== 'chart') throw new Error('heat');
        const cells = h.points.flatMap((r) => r.parts!).filter((c) => c?.value);
        expect(cells.length).toBeGreaterThan(0);
        for (const c of cells) expect(await total(role, c!.href!)).toBe(c!.value);
      }
    }
  });
});

describe('the filter bar', () => {
  const fault = model.objects.find((o) => o.name === 'fault')!;
  const offers = (view: string, role = 'office') => {
    const m = modelFor(model, [role]);
    return farFilterFields(
      m.objects,
      fault,
      m.views!.find((v) => v.name === view),
    ).map((f) => f.name);
  };
  it('offers what the view names over links', () => {
    // A link has no editor in the bar.
    expect(offers('list')).toEqual(['machine.hall', 'machine.site.name', 'machine.power']);
    expect(offers('board')).toEqual(['machine.since']);
    expect(offers('halls')).toEqual(['machine.hall']);
    expect(farFilterFields(model.objects, fault, undefined)).toEqual([]);
  });
  it('reads it from the address', () => {
    expect(parseFilters('machine.hall[in]=north,south&a.b.c=1')).toEqual([
      { field: 'machine.hall', op: 'in', value: 'north,south' },
      { field: 'a.b.c', op: 'eq', value: '1' },
    ]);
  });
});

describe('the check', () => {
  const said = (views: string, home = '') =>
    loadSpec(files(views, home)).diagnostics.map((d) => `${d.code} ${d.message} | ${d.hint ?? ''}`);
  it.each([
    ['machine.hal=north', /VW004 unknown filter field 'machine.hal' \| .*hall/],
    ['machine.hall=west', /VW004 .*west/],
    ['machine.site.nam=x', /VW004 unknown filter field 'machine.site.nam' \| .*name/],
    ['machine.site.name.x=x', /VW004/],
    ['machine.id=x', /VW004 unknown/],
    ['title.x=1', /VW004 unknown/],
  ])('%s', (filter, want) => {
    for (const type of ['type: list', 'type: report, group_by: [state], measures: [count]'])
      expect(said(`  v: { ${type}, filter: '${filter}' }\n`)).toContainEqual(
        expect.stringMatching(want),
      );
  });
  it('sorting and measures stay with the record', () => {
    expect(said('  v: { type: list, sort: machine.hall }\n')).toContainEqual(
      expect.stringMatching(/VW004/),
    );
    expect(
      said(
        "  v: { type: report, group_by: [state], measures: ['count where machine.hall=north'] }\n",
      ),
    ).toContainEqual(expect.stringMatching(/VW004/));
  });
});
