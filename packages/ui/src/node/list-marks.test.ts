// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** Marks in a list (D-299): stock below its limit, on the list and on a page. */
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
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadDashboard } from '../model/dashboard.js';
import { loadListView } from '../model/list-view.js';
import { renderList } from '../text/render.js';
import { createRecordSource } from './record-source.js';

const spec = loadSpec([
  { path: 'app.yaml', text: 'app: shop\nroles: [office]\ncurrency: EUR\n' },
  {
    path: 'objects/stock.yaml',
    text: 'object: stock\ntitle_field: item\nfields:\n  item: { type: text, required: true }\n  left: int\n  worth: money\npermissions: { office: all }\n',
  },
  {
    path: 'views/stock.yaml',
    text: `object: stock
views:
  list:
    type: list
    columns: [item, left, worth]
    sort: item
    marks:
      left: { danger: '<=0', warning: '<10' }
      worth: { bar: true }
  plain: { type: list, columns: [item, left], sort: item }
`,
  },
  {
    path: 'views/_app.yaml',
    text: 'pages:\n  home:\n    type: dashboard\n    blocks:\n      - list: { object: stock, view: list }\n',
  },
]);
const model = spec.model!;
let db: Db;
let tenantId: string;
const ctx = (): Ctx => ({ tenantId, roles: ['office'] });
const o = { lang: 'en' as const, roles: ['office'] };
beforeAll(async () => {
  expect(spec.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model), { model });
  tenantId = (await createPlatform(db).createTenant('T')).id;
  const svc = createRecordService(db, model);
  for (const [item, left, worth] of [
    ['Bolt', 0, '50.00'],
    ['Clip', 4, '200.00'],
    ['Drum', 40, null],
    ['Edge', null, '0.00'],
  ])
    await svc.insert(ctx(), 'stock', { item, left, worth });
}, 60_000);
afterAll(() => db.close());

it('marks the numbers of a list, and no empty ones', async () => {
  const vm = await loadListView(createRecordSource(db, model, ctx()), model, 'stock', '', o);
  expect(vm.rows.map((r) => r.cells.map((c) => c.mark))).toEqual([
    [undefined, { tone: 'danger' }, { bar: 0.25 }],
    [undefined, { tone: 'warning' }, { bar: 1 }],
    [undefined, undefined, undefined],
    [undefined, undefined, undefined],
  ]);
  const text = renderList(vm);
  expect(text).toMatch(/Bolt \| !! 0 \|/);
  expect(text).toMatch(/Clip \| +! 4 \|/);
});

it('marks them in a list block of a page', async () => {
  const page = await loadDashboard(
    createRecordSource(db, model, ctx()),
    model,
    model.pages!.find((p) => p.name === 'home')!,
    o,
  );
  expect(JSON.stringify(page)).toContain('"mark":{"tone":"danger"}');
});
