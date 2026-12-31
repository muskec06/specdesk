// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Totals under a list (D-305): those of a report over the same records, for every role. */
import {
  applyMigration,
  createAssignments,
  createPlatform,
  createRecordService,
  exportXlsx,
  importFile,
  parseQuery,
  readXlsx,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { loadSpec, modelFor } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { loadReportView } from '../model/report.js';
import { loadListView } from '../model/list-view.js';
import { renderList } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: shop\nroles: [boss, clerk, blind]\ncurrency: EUR\ncurrencies: [USD]\nrates: rate\n',
  },
  {
    path: 'objects/rate.yaml',
    text: 'object: rate\nfields:\n  currency: { type: select, options: [USD], required: true }\n  date: { type: date, required: true }\n  rate: { type: decimal, required: true, scale: 6, precision: 12 }\npermissions: { boss: all }\n',
  },
  {
    path: 'objects/sale.yaml',
    text: `object: sale
title_field: what
currency: { field: currency, date: day }
fields:
  what: { type: text, required: true }
  open: bool
  pieces: int
  day: { type: date, default: today }
  currency: { type: select, options: [EUR, USD], default: EUR }
  worth: { type: money, read: [boss, clerk] }
permissions: { boss: all, clerk: { ops: [read], where: open=true }, blind: { ops: [read] } }
`,
  },
  {
    path: 'views/sale.yaml',
    text: `object: sale
views:
  list: { type: list, columns: [what, pieces, worth], sort: what, page_size: 2, totals: [pieces, worth] }
  opened: { type: list, columns: [what, pieces, worth], group_by: open, sort: what, page_size: 2, totals: [pieces, worth] }
  each: { type: list, columns: [what, pieces], group_by: what, page_size: 100, totals: [pieces] }
  sums: { type: report, group_by: [open], measures: ['sum:pieces', 'sum:worth'], totals: true }
  counts: { type: report, group_by: [open], measures: ['sum:pieces'], totals: true }
`,
  },
  {
    path: 'views/_app.yaml',
    text: 'pages:\n  home:\n    type: dashboard\n    blocks:\n      - list: { object: sale, view: opened, limit: 1 }\n',
  },
]);
const model = spec.model!;
let db: Db;
let tenantId: string;
let svc: ReturnType<typeof createRecordService>;
const as = (role: string): Ctx => ({ tenantId, roles: [role] });
const source = (role: string) => createRecordSource(db, modelFor(model, [role]), as(role));
const list = (role: string, view: string, query = '') =>
  loadListView(
    source(role),
    modelFor(model, [role]),
    'sale',
    query,
    { lang: 'en', roles: [role] },
    view,
  );

beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  svc = createRecordService(db, model);
  await svc.insert(as('boss'), 'rate', { currency: 'USD', date: '2026-01-01', rate: '0.5' });
  for (const [what, open, pieces, currency, worth] of [
    ['A', true, 1, 'EUR', '10.10'],
    ['B', true, 2, 'USD', '20.20'],
    ['C', false, 4, 'EUR', '40.40'],
    ['D', true, 8, 'EUR', null],
    ['E', false, 16, 'USD', '0.10'],
  ])
    await svc.insert(as('boss'), 'sale', {
      ...{ what, open, pieces, currency, worth },
      day: '2026-02-01',
    });
}, 60_000);
afterAll(() => db.close());

describe('totals under a list', () => {
  it('are those of the report over the same records, for every role and filter', async () => {
    for (const role of ['boss', 'clerk', 'blind'])
      for (const query of ['', 'open=true', 'pieces[gt]=1', 'q=B', 'what=none']) {
        const vm = await list(role, 'list', query);
        const report = await loadReportView(
          source(role),
          modelFor(model, [role]),
          'sale',
          role === 'blind' ? 'counts' : 'sums',
          query,
          { lang: 'en', roles: [role] },
        );
        const cells = Object.values(vm.totals!.cells);
        const label = `${role} ${query}`;
        if (vm.total) expect(cells, label).toEqual(report.totals!.slice(-cells.length));
        else expect(cells.join(''), label).toBe('');
        expect(cells, label).toHaveLength(role === 'blind' ? 1 : 2);
      }
  });

  it('go over all pages, in the currency of the app, and say so', async () => {
    const vm = await list('boss', 'list');
    expect(vm.rows).toHaveLength(2);
    expect(vm.totals!.label).toBe('Total of all 5');
    expect(vm.totals!.cells['pieces']).toBe('31');
    // 10.10 + 20.20 × 0.5 + 40.40 + 0.10 × 0.5
    expect(vm.totals!.cells['worth']).toMatch(/60\.65/);
    expect(vm.totals!.note).toMatch(/EUR/);
    expect(renderList(vm)).toMatch(/Total of all 5 +\| +31 \|/);
  });

  it('stand under each group too, also over the pages', async () => {
    const group = async (role: string, q = '') =>
      (await list(role, 'opened', q)).groups!.map((g) => [g.label, g.totals!['pieces']]);
    const yes = ['Open: Yes', '11'];
    const no = ['Open: No', '20'];
    const all = [...(await group('boss')), ...(await group('boss', 'offset=4'))];
    expect(all).toHaveLength(2);
    expect(all).toEqual(expect.arrayContaining([yes, no]));
    expect(await group('clerk')).toEqual([yes]);
    expect(renderList(await list('clerk', 'opened'))).toContain('· pieces 11 ·');
  });

  it('are on a page block, over all records and not only its rows', async () => {
    const page = await loadDashboard(
      source('boss'),
      model,
      model.pages!.find((p) => p.name === 'home')!,
      { lang: 'en', roles: ['boss'] },
    );
    expect(JSON.stringify(page)).toContain('"pieces":"31"');
  });

  it('follow the filter of what is assigned to me', async () => {
    const people = createPlatform(db);
    const me = await people.createUser({ email: 'me@x.test', full_name: 'Me' });
    await people.addMember(tenantId, me.id, ['boss']);
    const mine: Ctx = { ...as('boss'), userId: me.id };
    const { rows } = await svc.list(mine, 'sale', { filter: { what: 'C' } });
    const id = rows[0]!.id as string;
    await createAssignments(db, model).assign(mine, 'sale', id, { user: 'me@x.test' });
    const r = await svc.list(mine, 'sale', { assignedToMe: true, totals: ['pieces'] });
    expect(r).toMatchObject({ total: 1, totals: { pieces: '4' } });
  });

  it('are refused where the field may not be read', async () => {
    const def = (role: string) => modelFor(model, [role]).objects.find((o) => o.name === 'sale')!;
    const ask = (role: string, q: string) =>
      parseQuery(def(role), new URLSearchParams(q), as(role));
    expect(ask('blind', '_totals=worth')).toMatchObject([{ code: 'QL001' }]);
    expect(ask('boss', '_totals=what')).toMatchObject([{ code: 'QL003' }]);
    expect(ask('boss', '_totals=nope')).toMatchObject([{ code: 'QL001' }]);
    await expect(svc.list(as('blind'), 'sale', { totals: ['worth'] })).rejects.toThrow();
  });

  it('are the last row of the Excel file, which an import does not take for a record', async () => {
    const file = async (role: string) => {
      const parts: Buffer[] = [];
      for await (const c of await exportXlsx(svc, model, as(role), 'sale', {}, { view: 'list' }))
        parts.push(c);
      return Buffer.concat(parts);
    };
    const rows = readXlsx(await file('boss')).rows.map((r) => r.cells);
    expect(rows).toHaveLength(7);
    expect(rows.at(-1)![0]).toBe('Total');
    expect(rows.at(-1)).toEqual(expect.arrayContaining(['31', '60.65']));
    expect(readXlsx(await file('blind')).rows.at(-1)!.cells).not.toContain('60.65');
    const back = await importFile(
      db,
      model,
      (tx) => createRecordService(tx, model),
      as('boss'),
      'sale',
      await file('boss'),
      {
        dryRun: true,
      },
    );
    expect(back.issues).toEqual([]);
    expect(back).toMatchObject({ rows: 5 });
  });

  it('leave the rows alone when a rate is missing, and say which', async () => {
    const old = await svc.insert(as('boss'), 'sale', {
      ...{ what: 'Old', open: true, currency: 'USD', worth: '1.00', day: '2020-01-01' },
    });
    const vm = await list('boss', 'list');
    expect(vm.rows).toHaveLength(2);
    expect(vm.totals!.cells).toEqual({});
    expect(vm.totals!.problem).toMatch(/USD/);
    expect(renderList(vm)).toMatch(/^! Total of all 6: .*USD/m);
    await svc.remove(as('boss'), 'sale', old.id);
  });

  it('find the groups of a late page among very many', async () => {
    const many = Array.from({ length: 230 }, (_, i) => `x${String(i).padStart(3, '0')}`);
    await db.transaction(async (tx) => {
      const s = createRecordService(tx, model);
      for (const what of many) await s.insert(as('boss'), 'sale', { what, open: true, pieces: 3 });
    });
    const vm = await list('boss', 'each', 'what[like]=x&offset=200');
    expect(vm.groups).toHaveLength(30);
    expect(vm.groups!.every((g) => g.totals!['pieces'] === '3')).toBe(true);
    expect(vm.totals!.cells['pieces']).toBe('690');
  }, 60_000);
});

it('check says what cannot be added up', () => {
  const said = (views: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      {
        path: 'objects/t.yaml',
        text: 'object: t\nfields: { name: text, n: int, m: int }\npermissions: { r: all }\n',
      },
      { path: 'views/t.yaml', text: `object: t\nviews:\n  list: { type: list, ${views} }\n` },
    ]).diagnostics.map((d) => d.code);
  expect(said('columns: [name, n], totals: [n]')).toEqual([]);
  expect(said('totals: [n]')).toEqual([]);
  expect(said('columns: [name, n], totals: [m]')).toEqual(['VW004']);
  expect(said('columns: [name, n], totals: [n, n]')).toEqual(['VW005']);
  expect(said('columns: [name, n], totals: [nn]')).toEqual(['VW002']);
  expect(said('columns: [name, n], totals: [name]')).toHaveLength(1);
});
